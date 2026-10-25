import type { StayAdjustment, TaskStatus } from "../generated/prisma/enums";
import { formatTimeOfDay, localInstant, type StayTimes } from "../operations/schedule";

/**
 * Whether an early check-in or a late check-out fits the cleaning schedule (Lot 9b), pure. Used before proposing one
 * (the automatic message, the guide), when the guest asks for it (re-checked in the request's transaction) and on the
 * request's page for the team. Times are local to the home (Africa/Casablanca), instants computed with the runtime's
 * time zone rules (lib/operations/schedule.ts).
 *
 * The preparation time (Organization.upsellPrepMinutes, default 180) is what the team needs between the moment a home
 * is free and the next guest's arrival (cleaning and linen).
 *
 * Early check-in at E = the check-in time − m, on the arrival day:
 * - refused when a cleaning of the home on an earlier day is still to do (late cleaning: the home isn't ready);
 * - the home is ready at once when nobody leaves that day and its preparation tasks of that day (cleaning, linen) are
 *   all done (or there are none);
 * - otherwise the work can start at F = the latest of the departing guest's check-out (their own late check-out
 *   included, when they asked for one) and the start of the first preparation task not done yet, as planned (Opérations:
 *   moving the task earlier makes an earlier arrival possible); E must be at least F + the preparation time.
 * Late check-out at L = the check-out time + m, on the departure day:
 * - refused once the stay's cleaning has started or is done;
 * - free when nobody arrives that day; otherwise the next arrival A (its check-in time, earlier when that guest asked
 *   for an early check-in, owner blocks included) must be at least L + the preparation time.
 * Both stay within the day (00:00 → 23:59).
 */

export interface Neighbour {
  bookingId: string;
  checkIn: Date;
  checkOut: Date;
  times: StayTimes;
}

export interface PrepTask {
  bookingId: string | null;
  type: "CLEANING" | "LINEN";
  /** Local day (UTC midnight). */
  scheduledDate: Date;
  startsAt: Date;
  status: TaskStatus;
}

/** An early check-in or late check-out already asked for (not cancelled nor refused). */
export interface AskedAdjustment {
  bookingId: string;
  kind: StayAdjustment;
  minutes: number;
}

export interface FeasibilityInput {
  stay: { id: string; checkIn: Date; checkOut: Date };
  times: StayTimes;
  timeZone: string;
  prepMinutes: number;
  /** The home's other stays (owner blocks and platform blocks included, cancelled ones excluded) around this one. */
  neighbours: readonly Neighbour[];
  /** The home's cleaning and linen tasks (not cancelled), up to the departure day. */
  tasks: readonly PrepTask[];
  /** Adjustments already asked for on the home's stays. */
  asked: readonly AskedAdjustment[];
}

export type FeasibilityRefusal = "OUT_OF_DAY" | "LATE_CLEANING" | "NOT_READY" | "NEXT_ARRIVAL" | "CLEANING_STARTED";

export type Feasibility = { ok: true; day: Date; minutes: number; at: Date } | { ok: false; reason: FeasibilityRefusal };

export const FEASIBILITY_LABEL: Record<FeasibilityRefusal, string> = {
  OUT_OF_DAY: "l'heure sortirait de la journée",
  LATE_CLEANING: "un ménage précédent n'est pas encore fait",
  NOT_READY: "le logement ne peut pas être prêt à temps (départ du voyageur précédent et temps de préparation)",
  NEXT_ARRIVAL: "un voyageur arrive le même jour : pas le temps de préparer le logement",
  CLEANING_STARTED: "le ménage du départ a déjà commencé",
};

const MINUTE = 60_000;
const DONE: readonly TaskStatus[] = ["DONE"];
const OPEN: readonly TaskStatus[] = ["TODO", "IN_PROGRESS"];
const same = (a: Date, b: Date) => a.getTime() === b.getTime();

function askedMinutes(asked: readonly AskedAdjustment[], bookingId: string, kind: StayAdjustment): number {
  return asked.filter((a) => a.bookingId === bookingId && a.kind === kind).reduce((m, a) => Math.max(m, a.minutes), 0);
}

export function earlyCheckin(input: FeasibilityInput, minutes: number): Feasibility {
  const { stay, times, timeZone: tz } = input;
  const local = times.checkInMinutes - minutes;
  if (!(minutes > 0) || local < 0) return { ok: false, reason: "OUT_OF_DAY" };
  const at = localInstant(stay.checkIn, local, tz);
  const ok: Feasibility = { ok: true, day: stay.checkIn, minutes: local, at };
  if (input.tasks.some((t) => t.type === "CLEANING" && t.scheduledDate.getTime() < stay.checkIn.getTime() && OPEN.includes(t.status) && t.bookingId !== stay.id)) {
    return { ok: false, reason: "LATE_CLEANING" };
  }
  const leaving = input.neighbours.filter((n) => n.bookingId !== stay.id && same(n.checkOut, stay.checkIn));
  const pending = input.tasks.filter((t) => same(t.scheduledDate, stay.checkIn) && !DONE.includes(t.status) && t.status !== "CANCELLED");
  const cleaningsDone = input.tasks.some((t) => t.type === "CLEANING" && same(t.scheduledDate, stay.checkIn) && DONE.includes(t.status));
  if (pending.length === 0 && (leaving.length === 0 || cleaningsDone)) return ok;
  let free = Number.NEGATIVE_INFINITY;
  for (const n of leaving) {
    const late = askedMinutes(input.asked, n.bookingId, "LATE_CHECKOUT");
    free = Math.max(free, localInstant(n.checkOut, n.times.checkOutMinutes + late, tz).getTime());
  }
  if (pending.length) free = Math.max(free, Math.min(...pending.map((t) => t.startsAt.getTime())));
  return free + input.prepMinutes * MINUTE <= at.getTime() ? ok : { ok: false, reason: "NOT_READY" };
}

export function lateCheckout(input: FeasibilityInput, minutes: number): Feasibility {
  const { stay, times, timeZone: tz } = input;
  const local = times.checkOutMinutes + minutes;
  if (!(minutes > 0) || local > 23 * 60 + 59) return { ok: false, reason: "OUT_OF_DAY" };
  const at = localInstant(stay.checkOut, local, tz);
  if (input.tasks.some((t) => t.type === "CLEANING" && t.bookingId === stay.id && (t.status === "IN_PROGRESS" || t.status === "DONE"))) {
    return { ok: false, reason: "CLEANING_STARTED" };
  }
  const arriving = input.neighbours.filter((n) => n.bookingId !== stay.id && same(n.checkIn, stay.checkOut));
  for (const n of arriving) {
    const early = askedMinutes(input.asked, n.bookingId, "EARLY_CHECKIN");
    const arrival = localInstant(n.checkIn, n.times.checkInMinutes - early, tz).getTime();
    if (at.getTime() + input.prepMinutes * MINUTE > arrival) return { ok: false, reason: "NEXT_ARRIVAL" };
  }
  return { ok: true, day: stay.checkOut, minutes: local, at };
}

export function stayAdjustmentFeasibility(kind: StayAdjustment, input: FeasibilityInput, minutes: number): Feasibility {
  return kind === "EARLY_CHECKIN" ? earlyCheckin(input, minutes) : lateCheckout(input, minutes);
}

/** "Arrivée à 13:00" / "Départ à 14:00" for the back-office. */
export function adjustmentLabel(kind: StayAdjustment, localMinutes: number): string {
  return `${kind === "EARLY_CHECKIN" ? "Arrivée anticipée à" : "Départ tardif à"} ${formatTimeOfDay(localMinutes)}`;
}

export const STAY_ADJUSTMENT_LABEL: Record<StayAdjustment, string> = { EARLY_CHECKIN: "Arrivée anticipée", LATE_CHECKOUT: "Départ tardif" };
