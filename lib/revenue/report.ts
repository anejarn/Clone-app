import { computeMetrics, type MetricsBooking } from "@/lib/dashboard/metrics";
import { addNights } from "@/lib/pricing/engine";

/**
 * The monthly revenue report of a home (Lot 12), pure: for each month, the dashboard's indicators of that home
 * (lib/dashboard/metrics.ts: occupancy = sold ÷ available nights, owner and platform blocks out of the available
 * nights; ADR = revenue ÷ sold nights with an amount; RevPAR = revenue ÷ available nights), compared with the previous
 * month and with the same month a year before when that month has data (at least one available night and one sold
 * night), and the revenue suggestions accepted (by hand or by the automatic mode) for the month's nights.
 */

export interface MonthWindow {
  /** yyyy-MM. */
  month: string;
  from: string;
  /** First night of the next month. */
  end: string;
}

/** The first night of the month of `iso`. */
export const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;

/** The month after `yyyy-MM`. */
export function nextMonth(month: string): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

export function previousMonth(month: string): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export const sameMonthLastYear = (month: string) => `${Number(month.slice(0, 4)) - 1}${month.slice(4)}`;

/** `count` months ending with the month of `lastMonth` (yyyy-MM), oldest first. */
export function monthWindows(lastMonth: string, count: number): MonthWindow[] {
  const months: string[] = [lastMonth];
  while (months.length < count) months.unshift(previousMonth(months[0]));
  return months.map((month) => ({ month, from: `${month}-01`, end: `${nextMonth(month)}-01` }));
}

export interface MonthAccepted {
  /** Suggestions accepted by hand for the month's nights. */
  accepted: number;
  /** Prices the automatic mode applied for the month's nights. */
  automatic: number;
}

export interface MonthRow {
  month: string;
  availableNights: number;
  soldNights: number;
  occupancyBps: number | null;
  adrCents: number | null;
  revparCents: number | null;
  revenueCents: number;
  /** RevPAR change against the previous month (basis points), null when either is null or the previous is 0. */
  revparVsPreviousBps: number | null;
  /** RevPAR of the same month a year before, when it has data. */
  revparLastYearCents: number | null;
  revparVsLastYearBps: number | null;
  accepted: MonthAccepted;
}

function delta(now: number | null, before: number | null): number | null {
  if (now === null || before === null || before === 0) return null;
  return Math.round(((now - before) * 10_000) / before);
}

/**
 * The report's rows (oldest first) for `months` months ending with `lastMonth`, from the home's bookings overlapping
 * them and the 12 months before (same-month comparisons). `accepted` by month (yyyy-MM).
 */
export function monthlyReport(input: {
  listingId: string;
  lastMonth: string;
  months: number;
  bookings: readonly MetricsBooking[];
  accepted: ReadonlyMap<string, MonthAccepted>;
}): MonthRow[] {
  const windows = monthWindows(input.lastMonth, input.months + 12);
  const metrics = new Map(
    windows.map((w) => {
      const m = computeMetrics({ from: w.from, end: w.end, listingIds: [input.listingId], bookings: input.bookings });
      return [w.month, m] as const;
    }),
  );
  return windows.slice(12).map((w) => {
    const m = metrics.get(w.month)!;
    const prev = metrics.get(previousMonth(w.month));
    const ly = metrics.get(sameMonthLastYear(w.month));
    const lyHasData = !!ly && ly.availableNights > 0 && ly.soldNights > 0;
    const revparLastYearCents = lyHasData ? ly.revparCents : null;
    return {
      month: w.month,
      availableNights: m.availableNights,
      soldNights: m.soldNights,
      occupancyBps: m.occupancyBps,
      adrCents: m.adrCents,
      revparCents: m.revparCents,
      revenueCents: m.revenueCents,
      revparVsPreviousBps: delta(m.revparCents, prev?.revparCents ?? null),
      revparLastYearCents,
      revparVsLastYearBps: delta(m.revparCents, revparLastYearCents),
      accepted: input.accepted.get(w.month) ?? { accepted: 0, automatic: 0 },
    };
  });
}

/** The occupancy (basis points) of `listingIds` over [from, end): the dashboard's rule; null without available nights. */
export function occupancyOver(listingIds: readonly string[], bookings: readonly MetricsBooking[], from: string, end: string): number | null {
  if (end <= from) return null;
  return computeMetrics({ from, end, listingIds, bookings }).occupancyBps;
}

/** The nights from `from` (included) to `end` (excluded). */
export function nightsFrom(from: string, end: string): string[] {
  const out: string[] = [];
  for (let n = from; n < end; n = addNights(n, 1)) out.push(n);
  return out;
}
