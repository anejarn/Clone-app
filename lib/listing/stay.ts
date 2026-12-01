import { madToEur } from "@/lib/finance/statement";
import { addNights, priceCalendar, stayNights, type PricedListing, type PricingRule } from "@/lib/pricing/engine";
import { SERVICE_FEE_RATE, breakdownOfStay } from "@/lib/pricing/stay";
import { applyDiscount } from "@/lib/promo/rules";
import { computeStayTax, taxGuests, type ListingTaxVersion, type OrgTaxVersion } from "@/lib/tax/engine";

/**
 * The public listing page's calendar and price breakdown (V2-3, brought forward), pure: no database, no clock, so the
 * page's client island and the tests compute exactly what the server's quote does (lib/server/bookings.ts quoteStay).
 * Amounts are integer centimes of dirham (MAD).
 */

/** One night as the public site sees it: its price and minimum stay, never the name of the season or event behind them. */
export interface PublicNight {
  /** yyyy-MM-dd */
  date: string;
  priceCents: number;
  /** The shortest stay that has this night (the listing's, raised by a season or an event). */
  minNights: number;
  /** No confirmed stay or owner block takes this night, nor the preparation days around one (lot 7). */
  free: boolean;
  /** A stay can start this night: free, and far enough ahead for the home's minimum notice. */
  arrival: boolean;
}

export interface PublicCalendarInput {
  listing: PricedListing & { preparationDays: number; minNoticeDays: number };
  rules: readonly PricingRule[];
  /** Confirmed stays and owner blocks, yyyy-MM-dd, checkout exclusive. */
  booked: readonly { checkIn: string; checkOut: string }[];
  /** The listing's local date. */
  today: string;
  days: number;
}

/**
 * `days` nights from `today`. A night is taken from `preparationDays` before an arrival up to `preparationDays` after a
 * departure: the same rule as availableAround (lib/server/catalog.ts), so a stay whose nights are all free is free.
 */
export function publicCalendar({ listing, rules, booked, today, days }: PublicCalendarInput): PublicNight[] {
  const p = listing.preparationDays;
  const taken = booked.map((b) => ({ from: addNights(b.checkIn, -p), to: addNights(b.checkOut, p) }));
  const firstArrival = addNights(today, listing.minNoticeDays);
  return priceCalendar(listing, rules, today, days).map((d) => {
    const free = !taken.some((t) => t.from <= d.date && d.date < t.to);
    return { date: d.date, priceCents: d.priceCents, minNights: d.minNights, free, arrival: free && d.date >= firstArrival };
  });
}

/** The longest stay the site books (quoteStay). */
export const MAX_STAY_NIGHTS = 60;

export type StayCheck =
  | { ok: true; nights: PublicNight[]; minNights: number }
  | { ok: false; reason: "NO_ARRIVAL" | "TAKEN" | "OUT_OF_CALENDAR" | "INVALID_DATES" | "TOO_LONG" | "MIN_NIGHTS"; minNights?: number };

/** Whether [checkIn, checkOut) can be asked for on this calendar: arrival allowed, every night free, minimum stay met. */
export function checkStay(calendar: readonly PublicNight[], checkIn: string, checkOut: string): StayCheck {
  if (checkOut <= checkIn) return { ok: false, reason: "INVALID_DATES" };
  const byDate = new Map(calendar.map((n) => [n.date, n]));
  const wanted = stayNights(checkIn, checkOut);
  if (wanted.length > MAX_STAY_NIGHTS) return { ok: false, reason: "TOO_LONG" };
  const nights = wanted.map((d) => byDate.get(d));
  if (nights.some((n) => !n)) return { ok: false, reason: "OUT_OF_CALENDAR" };
  const own = nights as PublicNight[];
  if (!own[0].arrival) return { ok: false, reason: "NO_ARRIVAL" };
  if (own.some((n) => !n.free)) return { ok: false, reason: "TAKEN" };
  // A stay's minimum is the highest of its nights' (effectiveMinNights, lib/pricing/engine.ts).
  const minNights = Math.max(...own.map((n) => n.minNights));
  if (own.length < minNights) return { ok: false, reason: "MIN_NIGHTS", minNights };
  return { ok: true, nights: own, minNights };
}

export interface StayGuests {
  adults: number;
  children: number;
  infants: number;
}

export interface TaxVersions {
  org: readonly OrgTaxVersion[];
  listing: readonly ListingTaxVersion[];
}

export interface StaySummary {
  nights: number;
  /** Σ of the nights' prices. */
  stayCents: number;
  /** The nights' price when they all have the same, else null (the breakdown then says « en moyenne »). */
  uniformNightlyCents: number | null;
  averageNightlyCents: number;
  cleaningFeeCents: number;
  /** Always 0 at Sigma (SERVICE_FEE_RATE): kept so the sum stays the quote's. */
  serviceFeeCents: number;
  /** V2-3: a promo code's discount on the nights (0 without one; never more than the nights). */
  discountCents: number;
  /** stay − discount + cleaning + service: what the booking records (Booking.totalCents) and the guest pays Sigma. */
  totalCents: number;
  /**
   * Estimated taxe de séjour, collected on top for the commune (Lot 5): every guest counted taxable unless the
   * organization's rules exempt their booking category (age unknown before the check-in, residence too). Null when
   * no rate is in force on any night of the stay (nothing is shown).
   */
  touristTaxCents: number | null;
  /** Nights with no rate in force (the estimate covers the others). */
  untaxedNights: number;
  /** total + estimated tax. */
  grandTotalCents: number;
  /** grandTotal at the organization's indicative EUR rate, rounded to the euro cent; null without a rate. */
  grandTotalEurCents: number | null;
}

/**
 * The breakdown shown for chosen dates: nights (each at its season or event price), cleaning, Sigma's (zero) service
 * fee, the estimated tourist tax and an indicative euro amount. `nightPrices` are the stay's nights in order.
 */
export function staySummary(input: {
  listingId: string;
  checkIn: string;
  checkOut: string;
  nightPrices: readonly { date: string; priceCents: number }[];
  cleaningFeeCents: number;
  guests: StayGuests;
  tax: TaxVersions;
  eurRateMicros: number | null;
  /** V2-3: a promo code's discount (lib/promo/rules.ts promoDiscount); the tax is never reduced. */
  discountCents?: number;
}): StaySummary {
  const expected = stayNights(input.checkIn, input.checkOut);
  if (expected.length !== input.nightPrices.length || expected.some((d, i) => input.nightPrices[i].date !== d)) {
    throw new RangeError("nightPrices must be the stay's nights, in order");
  }
  for (const n of input.nightPrices) {
    if (!Number.isSafeInteger(n.priceCents) || n.priceCents < 0) throw new RangeError(`not an amount of centimes: ${n.priceCents}`);
  }
  if (!Number.isSafeInteger(input.cleaningFeeCents) || input.cleaningFeeCents < 0) throw new RangeError(`not an amount of centimes: ${input.cleaningFeeCents}`);
  const nights = expected.length;
  const stayCents = input.nightPrices.reduce((s, n) => s + n.priceCents, 0);
  const b = breakdownOfStay(stayCents, nights, input.cleaningFeeCents, SERVICE_FEE_RATE);
  const tax = computeStayTax({
    listingId: input.listingId,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    guests: taxGuests({ checkIn: input.checkIn, ...input.guests }, []),
    orgVersions: input.tax.org,
    listingVersions: input.tax.listing,
  });
  const touristTaxCents = nights > 0 && tax.missingRateNights < nights ? tax.totalCents : null;
  const d = applyDiscount({ stayCents: b.stayCents, cleaningFeeCents: b.cleaningFeeCents, serviceFeeCents: b.serviceFeeCents, touristTaxCents }, input.discountCents ?? 0);
  const grandTotalCents = d.grandTotalCents;
  const first = input.nightPrices[0]?.priceCents ?? 0;
  return {
    nights,
    stayCents: b.stayCents,
    uniformNightlyCents: nights > 0 && input.nightPrices.every((n) => n.priceCents === first) ? first : null,
    averageNightlyCents: nights ? Math.round(stayCents / nights) : 0,
    cleaningFeeCents: b.cleaningFeeCents,
    serviceFeeCents: b.serviceFeeCents,
    discountCents: d.discountCents,
    totalCents: d.totalCents,
    touristTaxCents,
    untaxedNights: touristTaxCents === null ? 0 : tax.missingRateNights,
    grandTotalCents,
    grandTotalEurCents: input.eurRateMicros ? madToEur(grandTotalCents, input.eurRateMicros) : null,
  };
}

/** "≈ 123,45 €": an indicative amount in euro cents, French format. */
export function formatEur(cents: number): string {
  if (!Number.isSafeInteger(cents)) throw new RangeError(`not an amount of cents: ${cents}`);
  const abs = Math.abs(cents);
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${cents < 0 ? "-" : ""}${whole},${String(abs % 100).padStart(2, "0")} €`;
}
