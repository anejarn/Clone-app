import type { ServiceRequestStatus, UpsellVia } from "../generated/prisma/enums";
import { ratioBps } from "../dashboard/metrics";
import { UPSELL_TRIGGERS, type UpsellTrigger } from "./moments";

/**
 * Conversion of the proposals (Lot 9b), pure: integer centimes of dirham and basis points, no floating point.
 *
 * - « sent »: proposals that went with an automatic message (UpsellOffer.sentAt), in the period;
 * - « converted »: those sent proposals that got at least one request (any status: the guest asked);
 * - conversion rate = converted ÷ sent (basis points, half away from zero), null without a proposal sent;
 * - requests: every request made from a proposal (message link or the guide's proposal block), and among them the
 *   revenue and margin of those confirmed or done (a cancelled or refused request brings nothing; a quote not priced
 *   yet counts 0 until the team sets its price);
 * - « guide only »: requests from a proposal shown in the guide when no message carried it.
 */

export interface OfferRequest {
  status: ServiceRequestStatus;
  via: UpsellVia;
  saleTotalCents: number | null;
  marginCents: number | null;
}

export interface OfferRow {
  trigger: UpsellTrigger;
  sent: boolean;
  requests: readonly OfferRequest[];
}

export interface MomentStats {
  sent: number;
  converted: number;
  conversionBps: number | null;
  requests: number;
  /** Confirmed or done. */
  confirmed: number;
  saleCents: number;
  marginCents: number;
}

export interface UpsellStats {
  byMoment: ({ trigger: UpsellTrigger } & MomentStats)[];
  total: MomentStats;
  /** Requests from the guide's proposal of a moment no message carried. */
  guideOnly: { requests: number; confirmed: number; saleCents: number; marginCents: number };
}

const COUNTED: readonly ServiceRequestStatus[] = ["CONFIRMED", "DONE"];

function empty(): MomentStats {
  return { sent: 0, converted: 0, conversionBps: null, requests: 0, confirmed: 0, saleCents: 0, marginCents: 0 };
}

function addRequests(s: { requests: number; confirmed: number; saleCents: number; marginCents: number }, rows: readonly OfferRequest[]) {
  for (const r of rows) {
    s.requests += 1;
    if (!COUNTED.includes(r.status)) continue;
    s.confirmed += 1;
    s.saleCents += r.saleTotalCents ?? 0;
    s.marginCents += r.marginCents ?? 0;
  }
}

export function upsellStats(offers: readonly OfferRow[]): UpsellStats {
  const by = new Map<UpsellTrigger, MomentStats>(UPSELL_TRIGGERS.map((t) => [t, empty()]));
  const total = empty();
  const guideOnly = { requests: 0, confirmed: 0, saleCents: 0, marginCents: 0 };
  for (const o of offers) {
    const m = by.get(o.trigger);
    if (!m) continue;
    if (!o.sent) {
      addRequests(guideOnly, o.requests);
      continue;
    }
    for (const s of [m, total]) {
      s.sent += 1;
      if (o.requests.length) s.converted += 1;
      addRequests(s, o.requests);
    }
  }
  for (const s of [...by.values(), total]) s.conversionBps = ratioBps(s.converted, s.sent);
  return { byMoment: UPSELL_TRIGGERS.map((trigger) => ({ trigger, ...by.get(trigger)! })), total, guideOnly };
}
