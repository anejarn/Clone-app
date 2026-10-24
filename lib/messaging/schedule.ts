import { addDays, isoDay } from "../admin/calendar";
import type { AutoMessageTrigger } from "../generated/prisma/enums";
import { localInstant } from "../operations/schedule";

/**
 * When the automatic messages of a stay go (Lot 8), pure. Times are local to the home (Africa/Casablanca: UTC+1, UTC+0
 * during Ramadan), computed with the runtime's time zone rules (lib/operations/schedule.ts), never Postgres'.
 *
 * - BOOKING_CONFIRMED: at once (when the booking is written);
 * - BEFORE_ARRIVAL_3D / BEFORE_ARRIVAL_1D: three days / the day before the arrival, at the template's time (10:00);
 * - ARRIVAL_DAY: the arrival day in the morning (09:00);
 * - MID_STAY: stays of 4 nights or more only, on the night in the middle (check-in + ⌊nights / 2⌋ days), 10:00;
 * - DEPARTURE_DAY: the departure day (08:00), always at least an hour before the check-out time;
 * - AFTER_DEPARTURE_1D: the day after the departure (11:00), for the review request.
 *
 * Late bookings (written after a moment has passed) — planStay():
 * - a moment past its deadline is skipped (LATE): the confirmation once the arrival time has passed (or for a booking
 *   written more than 24 hours before it is planned, e.g. bookings older than the feature); J-3 / J-1 at the arrival
 *   time; the arrival message at the end of the arrival day; the mid-stay one on the departure day; the departure
 *   reminder at the check-out time; the review request 48 hours after its time;
 * - otherwise it is sent once, at once (catch-up), except: when the confirmation goes now, every other late moment is
 *   skipped (COVERED: the guest gets one message, not three); a late J-3 is skipped when J-1 is still to come or late
 *   too (COVERED).
 * So a booking confirmed two days before the arrival gets the confirmation now, then J-1 and the rest; one confirmed on
 * the arrival morning gets the confirmation only, then the departure reminder and the review request.
 */

export const DAY_MS = 86_400_000;
export const MID_STAY_MIN_NIGHTS = 4;
export const CONFIRMATION_MAX_AGE_MS = DAY_MS;

export const DEFAULT_SEND_MINUTES: Record<AutoMessageTrigger, number | null> = {
  BOOKING_CONFIRMED: null,
  BEFORE_ARRIVAL_3D: 10 * 60,
  BEFORE_ARRIVAL_1D: 10 * 60,
  ARRIVAL_DAY: 9 * 60,
  MID_STAY: 10 * 60,
  DEPARTURE_DAY: 8 * 60,
  AFTER_DEPARTURE_1D: 11 * 60,
};

export interface StayTiming {
  /** Local dates (UTC midnight of the day), as stored (@db.Date). */
  checkIn: Date;
  checkOut: Date;
  /** When the booking was written (createdAt). */
  bookedAt: Date;
  checkInMinutes: number;
  checkOutMinutes: number;
  timeZone: string;
}

export interface TriggerSetting {
  trigger: AutoMessageTrigger;
  /** The template's local time; null = the default. */
  sendAtMinutes: number | null;
}

const nightsOf = (s: Pick<StayTiming, "checkIn" | "checkOut">) => Math.round((s.checkOut.getTime() - s.checkIn.getTime()) / DAY_MS);
const sendAt = (t: TriggerSetting) => t.sendAtMinutes ?? DEFAULT_SEND_MINUTES[t.trigger] ?? 600;

/** The moment a trigger goes for a stay, or null when it doesn't apply (mid-stay of a short stay). */
export function triggerInstant(t: TriggerSetting, s: StayTiming): Date | null {
  const at = (day: Date, minutes: number) => localInstant(day, minutes, s.timeZone);
  switch (t.trigger) {
    case "BOOKING_CONFIRMED":
      return s.bookedAt;
    case "BEFORE_ARRIVAL_3D":
      return at(addDays(s.checkIn, -3), sendAt(t));
    case "BEFORE_ARRIVAL_1D":
      return at(addDays(s.checkIn, -1), sendAt(t));
    case "ARRIVAL_DAY":
      return at(s.checkIn, sendAt(t));
    case "MID_STAY": {
      const n = nightsOf(s);
      return n >= MID_STAY_MIN_NIGHTS ? at(addDays(s.checkIn, Math.floor(n / 2)), sendAt(t)) : null;
    }
    case "DEPARTURE_DAY":
      return at(s.checkOut, Math.max(0, Math.min(sendAt(t), s.checkOutMinutes - 60)));
    case "AFTER_DEPARTURE_1D":
      return at(addDays(s.checkOut, 1), sendAt(t));
  }
}

/** After this moment a trigger is useless: it is skipped rather than sent. */
export function triggerDeadline(trigger: AutoMessageTrigger, s: StayTiming, at: Date): Date {
  const arrival = localInstant(s.checkIn, s.checkInMinutes, s.timeZone);
  switch (trigger) {
    case "BOOKING_CONFIRMED":
      return new Date(Math.min(arrival.getTime(), s.bookedAt.getTime() + CONFIRMATION_MAX_AGE_MS));
    case "BEFORE_ARRIVAL_3D":
    case "BEFORE_ARRIVAL_1D":
      return arrival;
    case "ARRIVAL_DAY":
      return localInstant(addDays(s.checkIn, 1), 0, s.timeZone);
    case "MID_STAY":
      return localInstant(s.checkOut, 0, s.timeZone);
    case "DEPARTURE_DAY":
      return localInstant(s.checkOut, s.checkOutMinutes, s.timeZone);
    case "AFTER_DEPARTURE_1D":
      return new Date(at.getTime() + 2 * DAY_MS);
  }
}

export type PlanItem = { trigger: AutoMessageTrigger; scheduledAt: Date; skip?: undefined; catchUp: boolean } | { trigger: AutoMessageTrigger; skip: "LATE" | "COVERED" | "SHORT_STAY"; scheduledAt: Date };

/**
 * The plan of a stay's automatic messages at `now`, for the enabled triggers. `withConfirmation`: false when the
 * confirmation must not be planned (a re-plan of an existing booking, or the bookings already there when the
 * feature ships).
 */
export function planStay(s: StayTiming, enabled: readonly TriggerSetting[], now: Date, opts: { withConfirmation?: boolean } = {}): PlanItem[] {
  const t = now.getTime();
  const raw = enabled.map((e) => ({ e, at: triggerInstant(e, s) }));
  const conf = raw.find((r) => r.e.trigger === "BOOKING_CONFIRMED");
  const confirmationGoes = !!conf && opts.withConfirmation !== false && conf.at!.getTime() <= t + 60_000 && t < triggerDeadline("BOOKING_CONFIRMED", s, conf.at!).getTime();
  const out: PlanItem[] = [];
  for (const { e, at } of raw) {
    const trigger = e.trigger;
    if (!at) {
      out.push({ trigger, skip: "SHORT_STAY", scheduledAt: s.checkIn });
      continue;
    }
    if (trigger === "BOOKING_CONFIRMED") {
      out.push(confirmationGoes ? { trigger, scheduledAt: now, catchUp: false } : { trigger, skip: "LATE", scheduledAt: at });
      continue;
    }
    if (at.getTime() > t) {
      out.push({ trigger, scheduledAt: at, catchUp: false });
      continue;
    }
    // Late.
    if (t >= triggerDeadline(trigger, s, at).getTime()) out.push({ trigger, skip: "LATE", scheduledAt: at });
    else if (confirmationGoes) out.push({ trigger, skip: "COVERED", scheduledAt: at });
    else if (trigger === "BEFORE_ARRIVAL_3D" && raw.some((r) => r.e.trigger === "BEFORE_ARRIVAL_1D" && r.at && t < triggerDeadline("BEFORE_ARRIVAL_1D", s, r.at).getTime())) {
      out.push({ trigger, skip: "COVERED", scheduledAt: at });
    } else out.push({ trigger, scheduledAt: now, catchUp: true });
  }
  return out;
}

/** What a plan depends on: when it changes (new dates, new times), the scheduled messages are planned again. */
export function planKey(s: StayTiming, setting: TriggerSetting): string {
  return [isoDay(s.checkIn), isoDay(s.checkOut), setting.sendAtMinutes ?? "", s.checkInMinutes, s.checkOutMinutes, s.timeZone].join("|");
}
