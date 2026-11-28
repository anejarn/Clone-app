import "server-only";
import type { MetricsBooking } from "@/lib/dashboard/metrics";
import type { Prisma } from "@/lib/generated/prisma/client";
import { addNights, effectiveMinNights, isoNight, nightPrice, type PricingRule } from "@/lib/pricing";
import {
  DEFAULT_REVENUE_PARAMS,
  eventCoversNight,
  isChange,
  isolatedGaps,
  nightsFrom,
  occupancyOver,
  occupancyWindow,
  suggestNight,
  type Reason,
  type RevenueEventInput,
  type RevenueParams,
} from "@/lib/revenue";
import { db } from "../db";
import { pricingRules, revenueRule } from "../pricing";

/**
 * Gestion des revenus (Lot 12): the suggested prices of the free nights of the managed homes, from the pure rules
 * (lib/revenue/rules.ts) and the organization's data. Reads only (the writes are in apply.ts).
 *
 * For each home with a revenue_listings row and each free night of today … today + horizonDays − 1:
 * - reference price = the engine's price without revenue prices (base price + seasons and events of Prix);
 * - live price = the engine's price with them (what guests and the team see now);
 * - occupancy = dashboard's rule over the window around the night (this home, or every home of the organization);
 * - isolated gap = free run of at most gapMaxNights nights between two confirmed stays or blocks (any source);
 * - the revenue events covering the night.
 * A night is listed when the suggestion changes its live price or minimum stay.
 */

const DAY = 86_400_000;
const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

export async function revenueParams(organizationId: string, tx: Prisma.TransactionClient = db): Promise<RevenueParams> {
  const row = await tx.revenueSettings.findUnique({ where: { organizationId } });
  if (!row) return { ...DEFAULT_REVENUE_PARAMS };
  const { organizationId: _o, updatedAt: _u, ...p } = row;
  return p;
}

export function toEventInput(e: { id: string; name: string; startDate: Date; endDate: Date; adjustmentType: "PERCENT" | "FIXED"; percentBps: number | null; amountCents: number | null; toVerify: boolean }): RevenueEventInput {
  return {
    id: e.id,
    name: e.name,
    startDate: isoNight(e.startDate),
    endDate: isoNight(e.endDate),
    adjustment: e.adjustmentType === "FIXED" ? { type: "FIXED", cents: e.amountCents ?? 0 } : { type: "PERCENT", bps: e.percentBps ?? 0 },
    toVerify: e.toVerify,
  };
}

export interface PlannedNight {
  night: string;
  referenceCents: number;
  currentCents: number;
  currentMinNights: number;
  suggestedCents: number;
  suggestedMinNights: number | null;
  /** The minimum stay the suggestion leads to (suggestedMinNights, or the one without revenue prices). */
  targetMinNights: number;
  reasons: Reason[];
}

export interface ListingPlan {
  listingId: string;
  title: string;
  mode: "SUGGEST" | "AUTO";
  floorCents: number;
  ceilingCents: number;
  maxDailyChangeBps: number;
  lastAutoRunOn: string | null;
  nights: PlannedNight[];
}

/**
 * The plans of the managed homes of an organization (all of them, or `listingIds`), for `today` (yyyy-MM-dd, the
 * caller's « today » in Marrakech). Nights with no change are left out.
 */
export async function planRevenue(organizationId: string, today: string, opts: { listingIds?: readonly string[]; tx?: Prisma.TransactionClient } = {}): Promise<ListingPlan[]> {
  const tx = opts.tx ?? db;
  const params = await revenueParams(organizationId, tx);
  const managed = await tx.revenueListing.findMany({
    where: { organizationId, ...(opts.listingIds && { listingId: { in: [...opts.listingIds] } }), listing: { category: "HOME" } },
    select: {
      listingId: true,
      mode: true,
      floorCents: true,
      ceilingCents: true,
      maxDailyChangeBps: true,
      lastAutoRunOn: true,
      listing: { select: { title: true, priceCents: true, cleaningFeeCents: true, minNights: true } },
    },
    orderBy: [{ listing: { title: "asc" } }, { listingId: "asc" }],
  });
  if (!managed.length) return [];

  const end = addNights(today, params.horizonDays);
  const half = Math.ceil(params.occupancyWindowDays / 2) + 1;
  const pad = Math.max(half, params.gapMaxNights + 1);
  const from = addNights(today, -pad);
  const to = addNights(end, pad);
  const homes = await tx.listing.findMany({ where: { organizationId, category: "HOME" }, select: { id: true } });
  const homeIds = homes.map((h) => h.id);
  const managedIds = managed.map((m) => m.listingId);

  const [refRules, nightRows, events, bookings, rejected] = await Promise.all([
    pricingRules(organizationId, { from: asDate(today), to: asDate(end), revenue: false }, tx),
    tx.revenueNightPrice.findMany({
      where: { organizationId, listingId: { in: managedIds }, night: { gte: asDate(today), lt: asDate(end) } },
      select: { id: true, listingId: true, night: true, priceCents: true, minNights: true, updatedAt: true },
    }),
    tx.revenueEvent.findMany({ where: { organizationId, startDate: { lt: asDate(end) }, endDate: { gte: asDate(today) } }, orderBy: [{ startDate: "asc" }, { id: "asc" }] }),
    tx.booking.findMany({
      where: { organizationId, status: "CONFIRMED", checkIn: { lt: asDate(to) }, checkOut: { gt: asDate(from) }, ...(params.occupancyScope === "HOME" && { listingId: { in: managedIds } }) },
      select: { listingId: true, source: true, channelBlock: true, checkIn: true, checkOut: true },
    }),
    tx.revenueSuggestion.findMany({
      where: { organizationId, listingId: { in: managedIds }, status: "REJECTED", night: { gte: asDate(today), lt: asDate(end) } },
      select: { listingId: true, night: true, currentCents: true, suggestedCents: true, suggestedMinNights: true },
    }),
  ]);
  const eventInputs = events.map(toEventInput);
  const metricsBookings: MetricsBooking[] = bookings.map((b) => ({
    listingId: b.listingId,
    source: b.source,
    status: "CONFIRMED",
    channelBlock: b.channelBlock,
    checkIn: isoNight(b.checkIn),
    checkOut: isoNight(b.checkOut),
    amounts: null,
  }));
  const extended = nightsFrom(from, to);
  const orgOccupancy = new Map<string, number | null>();
  const rejectedKey = (l: string, n: string, cur: number, s: number, m: number | null) => `${l}|${n}|${cur}|${s}|${m ?? ""}`;
  const rejectedSet = new Set(rejected.map((r) => rejectedKey(r.listingId, isoNight(r.night), r.currentCents, r.suggestedCents, r.suggestedMinNights)));

  return managed.map((m) => {
    const listing = { id: m.listingId, ...m.listing };
    const own = refRules.filter((r) => r.listingIds === null || r.listingIds.includes(m.listingId));
    const live: PricingRule[] = [...own, ...nightRows.filter((r) => r.listingId === m.listingId).map(revenueRule)];
    const booked = new Set<string>();
    for (const b of metricsBookings) if (b.listingId === m.listingId) for (let n = b.checkIn; n < b.checkOut; n = addNights(n, 1)) booked.add(n);
    const gaps = isolatedGaps(extended, booked, params.gapMaxNights);
    const nights: PlannedNight[] = [];
    for (let n = today, lead = 0; n < end; n = addNights(n, 1), lead++) {
      if (booked.has(n)) continue;
      const next = addNights(n, 1);
      const referenceCents = nightPrice(listing, own, n).priceCents;
      const refMin = effectiveMinNights(listing, own, n, next);
      const currentCents = nightPrice(listing, live, n).priceCents;
      const currentMinNights = effectiveMinNights(listing, live, n, next);
      const w = occupancyWindow(n, params.occupancyWindowDays);
      let occupancyBps: number | null;
      if (params.occupancyScope === "HOME") occupancyBps = occupancyOver([m.listingId], metricsBookings, w.from, w.end);
      else {
        if (!orgOccupancy.has(n)) orgOccupancy.set(n, occupancyOver(homeIds, metricsBookings, w.from, w.end));
        occupancyBps = orgOccupancy.get(n)!;
      }
      const s = suggestNight(
        { night: n, referenceCents, leadDays: lead, occupancyBps, gapLength: gaps.get(n) ?? null, minNights: refMin, events: eventInputs.filter((e) => eventCoversNight(e, n)) },
        params,
        { floorCents: m.floorCents, ceilingCents: m.ceilingCents },
      );
      const targetMinNights = s.suggestedMinNights ?? refMin;
      if (!isChange(currentCents, currentMinNights, s.suggestedCents, targetMinNights)) continue;
      if (rejectedSet.has(rejectedKey(m.listingId, n, currentCents, s.suggestedCents, s.suggestedMinNights))) continue;
      nights.push({ night: n, referenceCents, currentCents, currentMinNights, suggestedCents: s.suggestedCents, suggestedMinNights: s.suggestedMinNights, targetMinNights, reasons: s.reasons });
    }
    return {
      listingId: m.listingId,
      title: m.listing.title,
      mode: m.mode,
      floorCents: m.floorCents,
      ceilingCents: m.ceilingCents,
      maxDailyChangeBps: m.maxDailyChangeBps,
      lastAutoRunOn: m.lastAutoRunOn ? isoNight(m.lastAutoRunOn) : null,
      nights,
    };
  });
}

/** The live price and minimum stay of nights of a home (with revenue prices), for the journal of a change. */
export async function livePrices(tx: Prisma.TransactionClient, organizationId: string, listing: { id: string; priceCents: number; cleaningFeeCents: number; minNights: number }, nights: readonly string[]) {
  const sorted = [...nights].sort();
  if (!sorted.length) return new Map<string, { cents: number; minNights: number }>();
  const rules = await pricingRules(organizationId, { from: asDate(sorted[0]), to: new Date(asDate(sorted[sorted.length - 1]).getTime() + DAY), listingId: listing.id }, tx);
  return new Map(sorted.map((n) => [n, { cents: nightPrice(listing, rules, n).priceCents, minNights: effectiveMinNights(listing, rules, n, addNights(n, 1)) }]));
}
