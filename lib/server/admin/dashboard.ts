import "server-only";
import { isoDay } from "@/lib/admin/calendar";
import { LICENSE_ALERT_DAYS } from "@/lib/admin/license";
import { nextArrivals } from "@/lib/dashboard/alerts";
import { computeMetrics, type DashboardMetrics, type ReviewSummary } from "@/lib/dashboard/metrics";
import type { ReviewSource } from "@/lib/generated/prisma/enums";
import { summarizeBySource } from "@/lib/reviews/summary";
import type { DashboardPeriod } from "@/lib/dashboard/period";
import { todayInTimeZone } from "@/lib/dates";
import { localInstant } from "@/lib/operations/schedule";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { db } from "../db";
import { taskCounts } from "../operations/tasks";
import { ticketCounts } from "../operations/tickets";

/** Authorisations loi 80-14 are flagged this many days before they expire (lib/admin/license.ts). */
export { LICENSE_ALERT_DAYS };
const DAY = 86_400_000;

export interface DashboardCounts {
  /** Homes (biens) of the organization; experiences are not properties. */
  listings: number;
  /** Confirmed stays of guests (direct and platform) arriving today or later; owner blocks are not reservations. */
  upcomingBookings: number;
  /** Homes whose loi 80-14 authorisation is already expired or expires within LICENSE_ALERT_DAYS. */
  licensesExpiring: number;
  /** Homes still waiting for their authorisation (no number yet). */
  licensesPending: number;
  /** Field tasks of today (not cancelled). */
  tasksToday: number;
  /** Open field tasks (à faire, en cours) from today on that nobody is assigned to. */
  tasksUnassigned: number;
  /** Breakdowns still to fix (signalées, en cours, en attente). */
  ticketsOpen: number;
  /** Of which urgent. */
  ticketsUrgent: number;
}

/** Back-office dashboard counts, for one organization. "Today" is the date in Marrakech unless given. */
export async function dashboardCounts(organizationId: string, today = todayInTimeZone(MARRAKECH_TIMEZONE)): Promise<DashboardCounts> {
  const alertLimit = new Date(today.getTime() + LICENSE_ALERT_DAYS * DAY);
  const homes = { organizationId, category: "HOME" as const };
  const [listings, upcomingBookings, licensesExpiring, licensesPending, tasks, tickets] = await Promise.all([
    db.listing.count({ where: homes }),
    db.booking.count({ where: { organizationId, status: "CONFIRMED", source: { not: "OWNER" }, checkIn: { gte: today } } }),
    db.listing.count({ where: { ...homes, licenseExpiresAt: { lte: alertLimit } } }),
    db.listing.count({ where: { ...homes, licenseExpiresAt: null } }),
    taskCounts(organizationId, today),
    ticketCounts(organizationId),
  ]);
  return { listings, upcomingBookings, licensesExpiring, licensesPending, ...tasks, ...tickets };
}

export interface LicenseAlert {
  id: string;
  title: string;
  licenseNumber: string | null;
  licenseExpiresAt: Date;
}

/** The homes behind licensesExpiring, soonest first. */
export async function expiringLicenses(organizationId: string, today = todayInTimeZone(MARRAKECH_TIMEZONE), take = 10): Promise<LicenseAlert[]> {
  const alertLimit = new Date(today.getTime() + LICENSE_ALERT_DAYS * DAY);
  const rows = await db.listing.findMany({
    where: { organizationId, category: "HOME", licenseExpiresAt: { lte: alertLimit } },
    select: { id: true, title: true, licenseNumber: true, licenseExpiresAt: true },
    orderBy: [{ licenseExpiresAt: "asc" }, { id: "asc" }],
    take,
  });
  return rows.map((r) => ({ ...r, licenseExpiresAt: r.licenseExpiresAt! }));
}

// ---------- Indicators (Lot 8b): associés only ----------

export interface DashboardIndicators {
  period: DashboardPeriod;
  /** The home filtered on, or null for every home. */
  listingId: string | null;
  listings: { id: string; title: string }[];
  metrics: DashboardMetrics;
  /** Lot 9b: every source (site, guide, platforms typed in), with the period's split by source and the reviews to answer. */
  reviews: { period: ReviewSummary; allTime: ReviewSummary; bySource: ({ source: ReviewSource } & ReviewSummary)[]; toAnswer: number };
}

/**
 * Occupancy, ADR, RevPAR, revenue by source and by home, and reviews, for one organization and period
 * (lib/dashboard/metrics.ts says how each is counted). Three queries whatever the number of stays: the homes, the
 * stays overlapping the period with their split (one join), and the reviews grouped by rating (period, all time).
 * The caller checks the role (canSeeDashboardIndicators); `listingId` must be one of the organization's homes, else
 * the filter is dropped.
 */
export async function dashboardIndicators(organizationId: string, period: DashboardPeriod, listingId: string | null = null): Promise<DashboardIndicators> {
  const all = await db.listing.findMany({ where: { organizationId, category: "HOME" }, select: { id: true, title: true }, orderBy: [{ title: "asc" }, { id: "asc" }] });
  const filter = listingId && all.some((l) => l.id === listingId) ? listingId : null;
  const ids = filter ? [filter] : all.map((l) => l.id);
  const from = new Date(`${period.from}T00:00:00Z`);
  const end = new Date(`${period.end}T00:00:00Z`);
  // Reviews are instants: the period's local midnights in Marrakech.
  const createdAt = { gte: localInstant(from, 0, MARRAKECH_TIMEZONE), lt: localInstant(end, 0, MARRAKECH_TIMEZONE) };
  const reviewWhere = { organizationId, ...(filter && { listingId: filter }), listing: { category: "HOME" as const } };
  const [bookings, periodReviews, allReviews] = await Promise.all([
    db.booking.findMany({
      where: {
        organizationId,
        listingId: { in: ids },
        checkIn: { lt: end },
        checkOut: { gt: from },
        // A cancelled booking only matters when something was kept of it (a complete split).
        OR: [{ status: "CONFIRMED" }, { finance: { is: { status: "COMPLETE" } } }],
      },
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
    db.review.groupBy({ by: ["rating", "source"], where: { ...reviewWhere, createdAt }, _count: { _all: true } }),
    db.review.groupBy({ by: ["rating", "source"], where: reviewWhere, _count: { _all: true } }),
  ]);
  const toAnswer = await db.review.count({ where: { ...reviewWhere, reply: null, source: { not: "SITE" } } });
  const metrics = computeMetrics({
    from: period.from,
    end: period.end,
    listingIds: ids,
    bookings: bookings.map((b) => ({
      listingId: b.listingId,
      source: b.source,
      status: b.status,
      channelBlock: b.channelBlock,
      checkIn: isoDay(b.checkIn),
      checkOut: isoDay(b.checkOut),
      amounts:
        b.finance?.status === "COMPLETE"
          ? { grossCents: b.finance.grossCents, cleaningCents: b.finance.cleaningSigmaCents + b.finance.cleaningOwnerCents, platformFeeCents: b.finance.platformFeeCents }
          : null,
    })),
  });
  const groups = (rows: { rating: number; source: ReviewSource; _count: { _all: number } }[]) => rows.map((r) => ({ rating: r.rating, source: r.source, count: r._count._all }));
  const p = summarizeBySource(groups(periodReviews));
  return { period, listingId: filter, listings: all, metrics, reviews: { period: p.all, allTime: summarizeBySource(groups(allReviews)).all, bySource: p.bySource, toAnswer } };
}

export interface LateCleaning {
  id: string;
  listingTitle: string;
  scheduledDate: Date;
  endsAt: Date;
  status: "TODO" | "IN_PROGRESS";
  assigneeName: string | null;
  nextArrival: Date | null;
  imminent: boolean;
}

/** How far ahead the next arrival after a late cleaning is looked for. */
export const LATE_CLEANING_ARRIVAL_DAYS = 30;

/**
 * Cleanings whose window is over and that are still à faire or en cours, oldest first, with the next arrival in the
 * home (lib/dashboard/alerts.ts). Two queries: the late cleanings (and their count), then the arrivals of their homes.
 */
export async function lateCleanings(organizationId: string, now = new Date(), take = 10): Promise<{ count: number; items: LateCleaning[] }> {
  const where = { organizationId, listingId: { not: null }, type: "CLEANING" as const, status: { in: ["TODO" as const, "IN_PROGRESS" as const] }, endsAt: { lt: now } };
  const [count, rows] = await Promise.all([
    db.task.count({ where }),
    db.task.findMany({
      where,
      select: { id: true, listingId: true, scheduledDate: true, endsAt: true, status: true, assignee: { select: { name: true } }, listing: { select: { title: true } } },
      orderBy: [{ endsAt: "asc" }, { id: "asc" }],
      take,
    }),
  ]);
  if (!rows.length) return { count, items: [] };
  const today = todayInTimeZone(MARRAKECH_TIMEZONE, now.getTime());
  const earliest = rows.reduce((d, r) => (r.scheduledDate < d ? r.scheduledDate : d), rows[0].scheduledDate);
  const arrivals = await db.booking.findMany({
    where: { organizationId, listingId: { in: [...new Set(rows.map((r) => r.listingId!))] }, status: "CONFIRMED", channelBlock: false, checkIn: { gte: earliest, lte: new Date(today.getTime() + LATE_CLEANING_ARRIVAL_DAYS * DAY) } },
    select: { listingId: true, checkIn: true },
  });
  const next = nextArrivals(
    rows.map((r) => ({ id: r.id, listingId: r.listingId!, scheduledDate: isoDay(r.scheduledDate) })),
    arrivals.map((a) => ({ listingId: a.listingId, checkIn: isoDay(a.checkIn) })),
    isoDay(today),
  );
  return {
    count,
    items: rows.map((r, i) => ({
      id: r.id,
      listingTitle: r.listing?.title ?? "",
      scheduledDate: r.scheduledDate,
      endsAt: r.endsAt,
      status: r.status as "TODO" | "IN_PROGRESS",
      assigneeName: r.assignee?.name ?? null,
      nextArrival: next[i].nextArrival ? new Date(`${next[i].nextArrival}T00:00:00Z`) : null,
      imminent: next[i].imminent,
    })),
  };
}
