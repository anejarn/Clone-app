import { describe, expect, it } from "vitest";
import { checkStay, formatEur, publicCalendar, staySummary, type TaxVersions } from "@/lib/listing/stay";
import { priceStay, type PricingRule } from "@/lib/pricing/engine";

/** The listing page's calendar and price breakdown (lib/listing/stay.ts): money, so every line is pinned down. */

const listing = { id: "L1", priceCents: 100_000, cleaningFeeCents: 25_000, minNights: 2, preparationDays: 1, minNoticeDays: 1 };
const rule = (over: Partial<PricingRule>): PricingRule => ({
  id: "r",
  kind: "SEASON",
  name: "Haute saison",
  startDate: "2027-03-10",
  endDate: "2027-03-12",
  recurring: false,
  adjustment: { type: "PERCENT", bps: 5_000 },
  minNights: null,
  priority: 0,
  listingIds: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...over,
});
const noTax: TaxVersions = { org: [], listing: [] };
const tax: TaxVersions = {
  org: [{ id: "o", effectiveFrom: "2026-01-01", rateCents: 2_500, minorsExemptUnder: 18, residentsExempt: true }],
  listing: [],
};
const nightsOf = (from: string, prices: number[]) =>
  prices.map((priceCents, i) => ({ date: new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10), priceCents }));

describe("publicCalendar", () => {
  const cal = publicCalendar({
    listing,
    rules: [rule({ minNights: 4 })],
    booked: [{ checkIn: "2027-03-20", checkOut: "2027-03-23" }],
    today: "2027-03-01",
    days: 40,
  });
  const at = (d: string) => cal.find((n) => n.date === d)!;

  it("prices each night with the engine and raises the minimum stay inside a season", () => {
    expect(at("2027-03-09")).toMatchObject({ priceCents: 100_000, minNights: 2 });
    expect(at("2027-03-10")).toMatchObject({ priceCents: 150_000, minNights: 4 });
    expect(at("2027-03-13")).toMatchObject({ priceCents: 100_000, minNights: 2 });
  });

  it("takes the booked nights and the preparation days around them, and keeps the minimum notice", () => {
    expect(at("2027-03-18").free).toBe(true);
    for (const d of ["2027-03-19", "2027-03-20", "2027-03-22", "2027-03-23"]) expect(at(d).free, d).toBe(false);
    expect(at("2027-03-24").free).toBe(true);
    expect(at("2027-03-01")).toMatchObject({ free: true, arrival: false });
    expect(at("2027-03-02")).toMatchObject({ free: true, arrival: true });
  });

  it("never carries the name of the season or event behind a price", () => {
    expect(JSON.stringify(cal)).not.toContain("Haute saison");
  });

  it("checks a stay like the server's quote", () => {
    expect(checkStay(cal, "2027-03-05", "2027-03-07")).toMatchObject({ ok: true, minNights: 2 });
    expect(checkStay(cal, "2027-03-05", "2027-03-06")).toMatchObject({ ok: false, reason: "MIN_NIGHTS", minNights: 2 });
    expect(checkStay(cal, "2027-03-09", "2027-03-11")).toMatchObject({ ok: false, reason: "MIN_NIGHTS", minNights: 4 });
    // Departure on the first preparation night is fine; one more night is not.
    expect(checkStay(cal, "2027-03-16", "2027-03-19")).toMatchObject({ ok: true });
    expect(checkStay(cal, "2027-03-16", "2027-03-20")).toMatchObject({ ok: false, reason: "TAKEN" });
    expect(checkStay(cal, "2027-03-01", "2027-03-04")).toMatchObject({ ok: false, reason: "NO_ARRIVAL" });
    expect(checkStay(cal, "2027-04-05", "2027-04-20")).toMatchObject({ ok: false, reason: "OUT_OF_CALENDAR" });
    expect(checkStay(cal, "2027-03-07", "2027-03-07")).toMatchObject({ ok: false, reason: "INVALID_DATES" });
  });
});

describe("staySummary", () => {
  const base = { listingId: "L1", cleaningFeeCents: 25_000, guests: { adults: 2, children: 0, infants: 0 }, tax: noTax, eurRateMicros: null };

  it("is nights + cleaning, with no service fee, the same total as the pricing engine", () => {
    const rules = [rule({})];
    const p = priceStay(listing, rules, "2027-03-09", "2027-03-12");
    const s = staySummary({ ...base, checkIn: "2027-03-09", checkOut: "2027-03-12", nightPrices: p.nightly });
    expect(s).toMatchObject({ nights: 3, stayCents: 400_000, cleaningFeeCents: 25_000, serviceFeeCents: 0, totalCents: 425_000 });
    expect(s.totalCents).toBe(p.totalCents);
    // 100 000 + 150 000 + 150 000: not uniform, average 133 333,33 → 133 333.
    expect(s.uniformNightlyCents).toBeNull();
    expect(s.averageNightlyCents).toBe(133_333);
    expect(s.touristTaxCents).toBeNull();
    expect(s.grandTotalCents).toBe(425_000);
    expect(s.grandTotalEurCents).toBeNull();
  });

  it("says the nightly price when every night costs the same", () => {
    const s = staySummary({ ...base, checkIn: "2027-05-01", checkOut: "2027-05-03", nightPrices: nightsOf("2027-05-01", [99_950, 99_950]) });
    expect(s).toMatchObject({ uniformNightlyCents: 99_950, stayCents: 199_900, totalCents: 224_900 });
  });

  it("adds the estimated tourist tax per taxable guest and night, children exempt by category", () => {
    const s = staySummary({
      ...base,
      tax,
      guests: { adults: 2, children: 1, infants: 1 },
      checkIn: "2027-05-01",
      checkOut: "2027-05-04",
      nightPrices: nightsOf("2027-05-01", [100_000, 100_000, 100_000]),
    });
    // 2 adults × 3 nights × 25,00 MAD; the child (2–17) and the baby are under 18.
    expect(s.touristTaxCents).toBe(15_000);
    expect(s.totalCents).toBe(325_000);
    expect(s.grandTotalCents).toBe(340_000);
  });

  it("counts the nights before a rate takes effect as untaxed, and none at all as no tax line", () => {
    const later: TaxVersions = { org: [{ ...tax.org[0], effectiveFrom: "2027-05-03" }], listing: [] };
    const s = staySummary({ ...base, tax: later, checkIn: "2027-05-01", checkOut: "2027-05-04", nightPrices: nightsOf("2027-05-01", [1, 1, 1]) });
    expect(s).toMatchObject({ touristTaxCents: 5_000, untaxedNights: 2 });
    const none = staySummary({ ...base, tax: later, checkIn: "2027-04-01", checkOut: "2027-04-03", nightPrices: nightsOf("2027-04-01", [1, 1]) });
    expect(none).toMatchObject({ touristTaxCents: null, untaxedNights: 0, grandTotalCents: 25_002 });
  });

  it("uses the listing's own tax rate when it has one", () => {
    const own: TaxVersions = { org: tax.org, listing: [{ id: "l", listingId: "L1", effectiveFrom: "2026-06-01", rateCents: 4_000 }] };
    const s = staySummary({ ...base, tax: own, checkIn: "2027-05-01", checkOut: "2027-05-02", nightPrices: nightsOf("2027-05-01", [50_000]) });
    expect(s.touristTaxCents).toBe(8_000);
  });

  it("gives an indicative euro amount at the organization's rate, rounded half up to the cent", () => {
    // 1 EUR = 10,8500 MAD: 1 085,00 MAD = 100,00 €; 1 000,00 MAD = 92,165… → 92,17 €.
    const a = staySummary({ ...base, cleaningFeeCents: 0, eurRateMicros: 10_850_000, checkIn: "2027-05-01", checkOut: "2027-05-02", nightPrices: nightsOf("2027-05-01", [108_500]) });
    expect(a.grandTotalEurCents).toBe(10_000);
    const b = staySummary({ ...base, cleaningFeeCents: 0, eurRateMicros: 10_850_000, checkIn: "2027-05-01", checkOut: "2027-05-02", nightPrices: nightsOf("2027-05-01", [100_000]) });
    expect(b.grandTotalEurCents).toBe(9_217);
    expect(formatEur(9_217)).toBe("92,17 €");
    expect(formatEur(123_456_789)).toBe("1 234 567,89 €");
  });

  it("refuses nights that aren't the stay's, or amounts that aren't centimes", () => {
    expect(() => staySummary({ ...base, checkIn: "2027-05-01", checkOut: "2027-05-03", nightPrices: nightsOf("2027-05-01", [1]) })).toThrow(RangeError);
    expect(() => staySummary({ ...base, checkIn: "2027-05-01", checkOut: "2027-05-02", nightPrices: nightsOf("2027-05-02", [1]) })).toThrow(RangeError);
    expect(() => staySummary({ ...base, checkIn: "2027-05-01", checkOut: "2027-05-02", nightPrices: nightsOf("2027-05-01", [1.5]) })).toThrow(RangeError);
    expect(() => staySummary({ ...base, cleaningFeeCents: -1, checkIn: "2027-05-01", checkOut: "2027-05-02", nightPrices: nightsOf("2027-05-01", [1]) })).toThrow(RangeError);
  });
});
