import { SOURCES } from "@/lib/admin/booking-sources";
import { allocate, mulDivRound } from "@/lib/finance/rounding";
import { monthWeights } from "@/lib/finance/split";
import type { BookingSource } from "@/lib/generated/prisma/enums";
import { stayNights } from "@/lib/pricing/engine";

/**
 * The indicators of the Sigma dashboard (Lot 8b, CLAUDE.md module 11), pure: no database, no clock. Amounts are
 * integer centimes of dirham; ratios are integer basis points (10 000 = 100 %), rounded half away from zero.
 *
 * **Nights.** A night is named by the local date of its evening (Africa/Casablanca, stored as UTC midnights); a stay
 * from checkIn to checkOut has the nights checkIn … checkOut − 1. Only the nights inside the period count: a stay
 * across two months counts in each month for its nights there.
 *
 * - **Capacity** = homes × nights of the period (every home of the organization, or the one filtered on).
 * - **Owner-blocked nights** (source OWNER, confirmed) are **taken out of the available nights**: the owner is using
 *   the home, Sigma could not sell it, so an owner staying a week does not lower Sigma's occupancy. Same for a
 *   platform's « Not available » block (channelBlock) without an amount: nobody can book those nights either. Both
 *   are shown next to the indicators.
 * - **Available nights** = capacity − owner-blocked − platform-blocked (never below 0).
 * - **Sold nights** = nights of confirmed guest stays (direct and platforms). A cancelled booking sells nothing.
 *   A platform block whose split has an amount (typed by an associé) is a stay: it is sold.
 * - **Occupancy** = sold ÷ available.
 *
 * **Revenue.** From the booking's financial split (BookingFinance, Lot 6), status COMPLETE only:
 * - accommodation revenue = gross − cleaning (taxe de séjour never included: it isn't revenue). Platform fees are
 *   included (the guest paid them, as hoteliers count ADR) and shown on their own;
 * - each amount is shared between the stay's nights like the finances do (lib/finance/split.ts monthWeights +
 *   lib/finance/rounding.ts allocate: in proportion to the nights of each month, largest remainder), then each month's
 *   share between its nights (largest remainder again). Adjoining periods add up exactly to the whole stay; a full
 *   month reads what the split puts in that month (default « NIGHTS » allocation) to within a centime per part (the
 *   split rounds each of its six parts by month, the dashboard rounds the gross and the cleaning).
 *   When the organization books revenue in the departure month (CHECKOUT), the Finances page follows that rule; the
 *   dashboard still counts revenue on the nights it pays for.
 * - a sold night whose stay has no complete split yet (iCal without amount, missing exchange rate) counts in the
 *   occupancy but not in revenue: it is reported as « nuits sans montant » and left out of the ADR's nights;
 * - what is kept of a cancelled booking (an amount typed on its split) is shown apart (« montant conservé des
 *   annulations ») and is in none of occupancy, ADR or RevPAR.
 *
 * - **ADR** (prix moyen par nuit vendue) = accommodation revenue ÷ sold nights with an amount;
 * - **RevPAR** (revenu par nuit disponible) = accommodation revenue ÷ available nights.
 * A ratio with nothing to divide by is null (shown « — »), never 0 or NaN.
 */

export interface StayAmounts {
  /** What the guest pays (cleaning included, taxe de séjour excluded): BookingFinance.grossCents. */
  grossCents: number;
  /** cleaningSigmaCents + cleaningOwnerCents. */
  cleaningCents: number;
  platformFeeCents: number;
}

export interface MetricsBooking {
  listingId: string;
  source: BookingSource;
  status: "CONFIRMED" | "CANCELLED";
  channelBlock: boolean;
  /** yyyy-MM-dd, checkOut exclusive. */
  checkIn: string;
  checkOut: string;
  /** The split's amounts when it is COMPLETE, else null. */
  amounts: StayAmounts | null;
}

export interface MetricsInput {
  /** First night and the day after the last night (half-open window). */
  from: string;
  end: string;
  /** The homes the indicators are about (bookings of other homes are ignored). */
  listingIds: readonly string[];
  bookings: readonly MetricsBooking[];
}

export interface Totals {
  soldNights: number;
  /** Sold nights whose stay has no complete split. */
  nightsWithoutAmount: number;
  /** Accommodation revenue (gross − cleaning). */
  revenueCents: number;
  /** Gross, cleaning included. */
  grossCents: number;
  platformFeeCents: number;
  /** Revenue ÷ sold nights with an amount; null without any. */
  adrCents: number | null;
}

export interface SourceRow extends Totals {
  source: Exclude<BookingSource, "OWNER">;
  /** Share of the accommodation revenue (basis points); null when the revenue is 0. */
  shareBps: number | null;
}

export interface ListingRow extends Totals {
  listingId: string;
  capacityNights: number;
  ownerBlockedNights: number;
  platformBlockedNights: number;
  availableNights: number;
  occupancyBps: number | null;
  revparCents: number | null;
}

export interface DashboardMetrics extends Totals {
  days: number;
  homes: number;
  capacityNights: number;
  ownerBlockedNights: number;
  platformBlockedNights: number;
  availableNights: number;
  occupancyBps: number | null;
  revparCents: number | null;
  /** Kept on cancelled bookings (gross), on their nights inside the period. */
  cancelledRetainedCents: number;
  bySource: SourceRow[];
  byListing: ListingRow[];
}

/** The platforms always listed by source, even at 0 (the others only when they have something). */
export const MAIN_SOURCES = ["DIRECT", "AIRBNB", "BOOKING", "AGODA", "TRIPCOM"] as const satisfies readonly BookingSource[];

const DAY = 86_400_000;
const ms = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/** Nights of [checkIn, checkOut) inside [from, end). */
export function nightsInWindow(checkIn: string, checkOut: string, from: string, end: string): number {
  const a = Math.max(ms(checkIn), ms(from));
  const b = Math.min(ms(checkOut), ms(end));
  return b > a ? Math.round((b - a) / DAY) : 0;
}

/**
 * The part of a stay's amount that falls on its nights inside [from, end): shared by month (as the finances do), then
 * by night within each month, largest remainder each time. Σ over adjoining windows = the amount.
 */
export function amountInWindow(amountCents: number, checkIn: string, checkOut: string, from: string, end: string): number {
  if (amountCents === 0 || nightsInWindow(checkIn, checkOut, from, end) === 0) return 0;
  const months = monthWeights(checkIn, checkOut, "NIGHTS");
  if (!months.length) return 0;
  const monthShares = allocate(amountCents, months.map((m) => m.nights));
  const nights = stayNights(checkIn, checkOut);
  let sum = 0;
  let i = 0;
  months.forEach((m, k) => {
    const mine = nights.slice(i, i + m.nights);
    i += m.nights;
    const inside = mine.filter((n) => n >= from && n < end).length;
    if (inside === 0) return;
    if (inside === mine.length) {
      sum += monthShares[k];
      return;
    }
    const perNight = allocate(monthShares[k], mine.map(() => 1));
    mine.forEach((n, j) => {
      if (n >= from && n < end) sum += perNight[j];
    });
  });
  return sum;
}

/** a ÷ b in basis points, or null when b is 0. */
export function ratioBps(a: number, b: number): number | null {
  return b > 0 ? mulDivRound(a, 10_000, b) : null;
}

/** An amount ÷ a number of nights, to the centime, or null when there are no nights. */
export function perNight(amountCents: number, nights: number): number | null {
  return nights > 0 ? mulDivRound(amountCents, 1, nights) : null;
}

const zeroTotals = (): Totals => ({ soldNights: 0, nightsWithoutAmount: 0, revenueCents: 0, grossCents: 0, platformFeeCents: 0, adrCents: null });

function finish<T extends Totals>(t: T): T {
  t.adrCents = perNight(t.revenueCents, t.soldNights - t.nightsWithoutAmount);
  return t;
}

export function computeMetrics(input: MetricsInput): DashboardMetrics {
  const { from, end } = input;
  const days = nightsInWindow(from, end, from, end);
  const homes = new Set(input.listingIds);
  const listings = new Map<string, ListingRow>();
  for (const id of homes) {
    listings.set(id, { listingId: id, capacityNights: days, ownerBlockedNights: 0, platformBlockedNights: 0, availableNights: 0, occupancyBps: null, revparCents: null, ...zeroTotals() });
  }
  const sources = new Map<string, SourceRow>();
  const sourceRow = (s: Exclude<BookingSource, "OWNER">) => {
    let r = sources.get(s);
    if (!r) sources.set(s, (r = { source: s, shareBps: null, ...zeroTotals() }));
    return r;
  };
  let cancelledRetainedCents = 0;

  for (const b of input.bookings) {
    const row = listings.get(b.listingId);
    if (!row) continue;
    const nights = nightsInWindow(b.checkIn, b.checkOut, from, end);
    if (nights === 0) continue;
    const share = (cents: number) => amountInWindow(cents, b.checkIn, b.checkOut, from, end);
    if (b.status === "CANCELLED") {
      if (b.source !== "OWNER" && b.amounts) cancelledRetainedCents += share(b.amounts.grossCents);
      continue;
    }
    if (b.source === "OWNER") {
      row.ownerBlockedNights += nights;
      continue;
    }
    if (b.channelBlock && !b.amounts) {
      row.platformBlockedNights += nights;
      continue;
    }
    const src = sourceRow(b.source);
    const add = (t: Totals) => {
      t.soldNights += nights;
      if (!b.amounts) {
        t.nightsWithoutAmount += nights;
        return;
      }
      const gross = share(b.amounts.grossCents);
      t.grossCents += gross;
      t.revenueCents += gross - share(b.amounts.cleaningCents);
      t.platformFeeCents += share(b.amounts.platformFeeCents);
    };
    add(row);
    add(src);
  }

  const total: DashboardMetrics = {
    days,
    homes: homes.size,
    capacityNights: 0,
    ownerBlockedNights: 0,
    platformBlockedNights: 0,
    availableNights: 0,
    occupancyBps: null,
    revparCents: null,
    cancelledRetainedCents,
    bySource: [],
    byListing: [],
    ...zeroTotals(),
  };
  for (const r of listings.values()) {
    r.availableNights = Math.max(0, r.capacityNights - r.ownerBlockedNights - r.platformBlockedNights);
    r.occupancyBps = ratioBps(r.soldNights, r.availableNights);
    r.revparCents = perNight(r.revenueCents, r.availableNights);
    finish(r);
    total.byListing.push(r);
    for (const k of ["capacityNights", "ownerBlockedNights", "platformBlockedNights", "availableNights", "soldNights", "nightsWithoutAmount", "revenueCents", "grossCents", "platformFeeCents"] as const) total[k] += r[k];
  }
  total.occupancyBps = ratioBps(total.soldNights, total.availableNights);
  total.revparCents = perNight(total.revenueCents, total.availableNights);
  finish(total);
  for (const s of SOURCES) {
    if (s === "OWNER") continue;
    const r = sources.get(s);
    if (!r && !(MAIN_SOURCES as readonly string[]).includes(s)) continue;
    const row = finish(r ?? { source: s, shareBps: null, ...zeroTotals() });
    row.shareBps = total.revenueCents > 0 ? ratioBps(row.revenueCents, total.revenueCents) : null;
    total.bySource.push(row);
  }
  return total;
}

export interface ReviewSummary {
  count: number;
  /** Average rating in hundredths (462 = 4,62 / 5); null without reviews. */
  averageHundredths: number | null;
  /** Count by rating, 5 to 1. */
  distribution: { rating: number; count: number }[];
}

/** Reviews grouped by rating (1–5; anything else ignored) → count, average, distribution. */
export function summarizeReviews(groups: readonly { rating: number; count: number }[]): ReviewSummary {
  const by = new Map<number, number>();
  for (const g of groups) {
    if (!Number.isInteger(g.rating) || g.rating < 1 || g.rating > 5 || g.count <= 0) continue;
    by.set(g.rating, (by.get(g.rating) ?? 0) + g.count);
  }
  const count = [...by.values()].reduce((s, n) => s + n, 0);
  const points = [...by].reduce((s, [r, n]) => s + r * n, 0);
  return {
    count,
    averageHundredths: count > 0 ? mulDivRound(points, 100, count) : null,
    distribution: [5, 4, 3, 2, 1].map((rating) => ({ rating, count: by.get(rating) ?? 0 })),
  };
}

const pct = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** 7_350 → "73,5 %", null → "—". */
export function formatBps(bps: number | null): string {
  return bps === null ? "—" : `${pct.format(bps / 100)} %`;
}
