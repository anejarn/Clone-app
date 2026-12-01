import "server-only";
import type { MetricsBooking } from "@/lib/dashboard/metrics";
import { isoNight } from "@/lib/pricing";
import { monthlyReport, monthWindows, parseReasons, type MonthAccepted, type MonthRow, type Reason } from "@/lib/revenue";
import { db } from "../db";
import { journalBatches } from "./journal";

/** Gestion des revenus (Lot 12): what the pages read. Every read takes the organization. */

const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

export interface RevenueHomeRow {
  id: string;
  title: string;
  priceCents: number;
  managed: { floorCents: number; ceilingCents: number; mode: "SUGGEST" | "AUTO"; maxDailyChangeBps: number; lastAutoRunOn: string | null } | null;
  pending: number;
}

export async function revenueHomes(organizationId: string): Promise<RevenueHomeRow[]> {
  const [homes, pending] = await Promise.all([
    db.listing.findMany({
      where: { organizationId, category: "HOME" },
      select: { id: true, title: true, priceCents: true, revenueListing: { select: { floorCents: true, ceilingCents: true, mode: true, maxDailyChangeBps: true, lastAutoRunOn: true } } },
      orderBy: [{ title: "asc" }, { id: "asc" }],
    }),
    db.revenueSuggestion.groupBy({ by: ["listingId"], where: { organizationId, status: "PENDING" }, _count: { _all: true } }),
  ]);
  const count = new Map(pending.map((p) => [p.listingId, p._count._all]));
  return homes.map((h) => ({
    id: h.id,
    title: h.title,
    priceCents: h.priceCents,
    managed: h.revenueListing ? { ...h.revenueListing, lastAutoRunOn: h.revenueListing.lastAutoRunOn ? isoNight(h.revenueListing.lastAutoRunOn) : null } : null,
    pending: count.get(h.id) ?? 0,
  }));
}

export interface SuggestionRow {
  id: string;
  night: string;
  currentCents: number;
  suggestedCents: number;
  currentMinNights: number;
  suggestedMinNights: number | null;
  reasons: Reason[];
}

export async function pendingSuggestions(organizationId: string, listingId: string, today: string, take = 400): Promise<SuggestionRow[]> {
  const rows = await db.revenueSuggestion.findMany({
    where: { organizationId, listingId, status: "PENDING", night: { gte: asDate(today) } },
    orderBy: { night: "asc" },
    take,
  });
  return rows.map((r) => ({
    id: r.id,
    night: isoNight(r.night),
    currentCents: r.currentCents,
    suggestedCents: r.suggestedCents,
    currentMinNights: r.currentMinNights,
    suggestedMinNights: r.suggestedMinNights,
    reasons: parseReasons(r.reasons),
  }));
}

export type { JournalBatch as ChangeBatch } from "./journal";

/** The latest changes of a home's prices (its nights and its base values), by batch (newest first). */
export async function changeHistory(organizationId: string, listingId: string, today: string, takeBatches = 15) {
  return journalBatches(organizationId, { listingId }, today, takeBatches);
}

/**
 * The monthly report of a home: `months` months ending with the month of `today`, with the dashboard's indicators
 * (lib/revenue/report.ts), from the home's stays of those months and the 12 before.
 */
export async function homeReport(organizationId: string, listingId: string, today: string, months = 6): Promise<MonthRow[]> {
  const lastMonth = today.slice(0, 7);
  const windows = monthWindows(lastMonth, months + 12);
  const from = asDate(windows[0].from);
  const end = asDate(windows[windows.length - 1].end);
  const [bookings, decided] = await Promise.all([
    db.booking.findMany({
      where: { organizationId, listingId, checkIn: { lt: end }, checkOut: { gt: from }, OR: [{ status: "CONFIRMED" }, { finance: { is: { status: "COMPLETE" } } }] },
      select: {
        listingId: true,
        source: true,
        status: true,
        channelBlock: true,
        checkIn: true,
        checkOut: true,
        finance: { select: { status: true, grossCents: true, cleaningSigmaCents: true, cleaningOwnerCents: true, platformFeeCents: true } },
      },
    }),
    db.revenueSuggestion.findMany({
      where: { organizationId, listingId, status: { in: ["ACCEPTED", "APPLIED"] }, night: { gte: asDate(windows[12].from), lt: end } },
      select: { night: true, status: true },
    }),
  ]);
  const metricsBookings: MetricsBooking[] = bookings.map((b) => ({
    listingId: b.listingId,
    source: b.source,
    status: b.status === "CANCELLED" ? "CANCELLED" : "CONFIRMED",
    channelBlock: b.channelBlock,
    checkIn: isoNight(b.checkIn),
    checkOut: isoNight(b.checkOut),
    amounts:
      b.finance?.status === "COMPLETE" ? { grossCents: b.finance.grossCents, cleaningCents: b.finance.cleaningSigmaCents + b.finance.cleaningOwnerCents, platformFeeCents: b.finance.platformFeeCents } : null,
  }));
  const accepted = new Map<string, MonthAccepted>();
  for (const d of decided) {
    const m = isoNight(d.night).slice(0, 7);
    const a = accepted.get(m) ?? { accepted: 0, automatic: 0 };
    if (d.status === "ACCEPTED") a.accepted++;
    else a.automatic++;
    accepted.set(m, a);
  }
  return monthlyReport({ listingId, lastMonth, months, bookings: metricsBookings, accepted });
}
