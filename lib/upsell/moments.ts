import type { AutoMessageTrigger } from "../generated/prisma/enums";
import { triggerInstant, type StayTiming } from "../messaging/schedule";
import { localInstant } from "../operations/schedule";

/**
 * « Ventes au bon moment » (Lot 9b), pure: the moments of a stay that can carry a service proposal. They are the
 * moments of the automatic messages (Lot 8, lib/messaging/schedule.ts) except the day after the departure (the stay is
 * over: nothing can be asked any more). A proposal goes with the moment's automatic message (lib/messaging/auto.ts) and
 * is shown in the guide while its moment lasts (momentWindow).
 */

export const UPSELL_TRIGGERS = ["BOOKING_CONFIRMED", "BEFORE_ARRIVAL_3D", "BEFORE_ARRIVAL_1D", "ARRIVAL_DAY", "MID_STAY", "DEPARTURE_DAY"] as const satisfies readonly AutoMessageTrigger[];
export type UpsellTrigger = (typeof UPSELL_TRIGGERS)[number];

export function isUpsellTrigger(t: unknown): t is UpsellTrigger {
  return typeof t === "string" && (UPSELL_TRIGGERS as readonly string[]).includes(t);
}

/** The moment in a guide link (?offre=…): short, readable, no enum in the URL. */
export const OFFER_SLUG: Record<UpsellTrigger, string> = {
  BOOKING_CONFIRMED: "reservation",
  BEFORE_ARRIVAL_3D: "j-3",
  BEFORE_ARRIVAL_1D: "j-1",
  ARRIVAL_DAY: "arrivee",
  MID_STAY: "mi-sejour",
  DEPARTURE_DAY: "depart",
};

export function triggerOfSlug(slug: unknown): UpsellTrigger | null {
  if (typeof slug !== "string") return null;
  return UPSELL_TRIGGERS.find((t) => OFFER_SLUG[t] === slug) ?? null;
}

/** French labels for the back-office. */
export const UPSELL_MOMENT_LABEL: Record<UpsellTrigger, string> = {
  BOOKING_CONFIRMED: "À la réservation (avec la confirmation)",
  BEFORE_ARRIVAL_3D: "3 jours avant l'arrivée (J-3)",
  BEFORE_ARRIVAL_1D: "La veille de l'arrivée (J-1)",
  ARRIVAL_DAY: "Le jour de l'arrivée",
  MID_STAY: "Au milieu du séjour (4 nuits et plus)",
  DEPARTURE_DAY: "Le jour du départ",
};

/** What Sigma suggests for each moment (shown next to the settings; the associés choose the services). */
export const UPSELL_MOMENT_HINT: Record<UpsellTrigger, string> = {
  BOOKING_CONFIRMED: "Transfert depuis l'aéroport.",
  BEFORE_ARRIVAL_3D: "Courses livrées, chef pour le premier soir.",
  BEFORE_ARRIVAL_1D: "Arrivée anticipée (seulement si le planning de ménage le permet).",
  ARRIVAL_DAY: "Excursions et activités ; départ tardif (seulement si le planning de ménage le permet).",
  MID_STAY: "Hammam, ménage supplémentaire, dîner.",
  DEPARTURE_DAY: "Transfert vers l'aéroport ; départ tardif si le planning le permet.",
};

export interface MomentWindow {
  opensAt: Date;
  closesAt: Date;
}

/**
 * While the guide shows a moment's proposal: from the moment's time (the template's, else the default) until the
 * arrival (moments before it) or the departure (moments during the stay). Null when the moment doesn't apply (the
 * middle of a stay of less than 4 nights).
 */
export function momentWindow(trigger: UpsellTrigger, s: StayTiming, sendAtMinutes: number | null = null): MomentWindow | null {
  const opensAt = triggerInstant({ trigger, sendAtMinutes }, s);
  if (!opensAt) return null;
  const arrival = localInstant(s.checkIn, s.checkInMinutes, s.timeZone);
  const departure = localInstant(s.checkOut, s.checkOutMinutes, s.timeZone);
  const before = trigger === "BOOKING_CONFIRMED" || trigger === "BEFORE_ARRIVAL_3D" || trigger === "BEFORE_ARRIVAL_1D";
  return { opensAt, closesAt: before ? arrival : departure };
}

/** The moments whose window contains `now`, latest first (the most relevant proposal on top). */
export function currentMoments(settings: readonly { trigger: UpsellTrigger; sendAtMinutes: number | null }[], s: StayTiming, now: Date): UpsellTrigger[] {
  const t = now.getTime();
  return settings
    .map((x) => ({ trigger: x.trigger, w: momentWindow(x.trigger, s, x.sendAtMinutes) }))
    .filter((x): x is { trigger: UpsellTrigger; w: MomentWindow } => !!x.w && x.w.opensAt.getTime() <= t && t < x.w.closesAt.getTime())
    .sort((a, b) => b.w.opensAt.getTime() - a.w.opensAt.getTime())
    .map((x) => x.trigger);
}
