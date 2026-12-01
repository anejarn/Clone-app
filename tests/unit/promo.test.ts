import { describe, expect, it } from "vitest";
import { staySummary } from "@/lib/listing/stay";
import { applyDiscount, checkPromo, normalizeCode, parsePromoForm, promoDiscount, type PromoRule } from "@/lib/promo";

/** Promo codes of the direct site (V2-3, lib/promo/): money in MAD centimes, pinned down. */

const rule = (over: Partial<PromoRule> = {}): PromoRule => ({
  code: "FIDELE",
  kind: "PERCENT",
  percentBps: 1_000,
  amountCents: null,
  validFrom: null,
  validUntil: null,
  minNights: 1,
  maxUses: null,
  oncePerGuest: false,
  allListings: true,
  listingIds: [],
  active: true,
  ...over,
});

describe("codes", () => {
  it("normalises what the guest types", () => {
    expect(normalizeCode("  fidele-2027 ")).toBe("FIDELE-2027");
    expect(normalizeCode("ab")).toBeNull();
    expect(normalizeCode("été")).toBeNull();
    expect(normalizeCode(42)).toBeNull();
  });
});

describe("discount on the nights", () => {
  it("a percentage is rounded half up to the centime", () => {
    expect(promoDiscount(rule({ percentBps: 1_000 }), 300_000)).toBe(30_000);
    expect(promoDiscount(rule({ percentBps: 1_250 }), 100_002)).toBe(12_500); // 12 500,25
    expect(promoDiscount(rule({ percentBps: 1_250 }), 100_004)).toBe(12_501); // 12 500,5 → up
    expect(promoDiscount(rule({ percentBps: 333 }), 33_333)).toBe(1_110); // 1 109,99
  });

  it("a fixed amount, never more than the nights: never below zero", () => {
    expect(promoDiscount(rule({ kind: "FIXED", percentBps: null, amountCents: 20_000 }), 300_000)).toBe(20_000);
    expect(promoDiscount(rule({ kind: "FIXED", percentBps: null, amountCents: 500_000 }), 300_000)).toBe(300_000);
    expect(promoDiscount(rule({ percentBps: 10_000 }), 300_000)).toBe(300_000);
    expect(promoDiscount(rule(), 0)).toBe(0);
    expect(() => promoDiscount(rule(), -1)).toThrow(RangeError);
  });

  it("with the cleaning fee and the tourist tax: neither is ever reduced", () => {
    const stay = { stayCents: 300_000, cleaningFeeCents: 31_000, serviceFeeCents: 0, touristTaxCents: 5_280 };
    expect(applyDiscount(stay, 30_000)).toEqual({ discountCents: 30_000, totalCents: 301_000, grandTotalCents: 306_280 });
    // A discount bigger than the nights stops at the nights: cleaning and tax still due.
    expect(applyDiscount(stay, 900_000)).toEqual({ discountCents: 300_000, totalCents: 31_000, grandTotalCents: 36_280 });
    expect(applyDiscount({ ...stay, touristTaxCents: null }, 0)).toEqual({ discountCents: 0, totalCents: 331_000, grandTotalCents: 331_000 });
  });

  it("in the stay's breakdown: total and grand total lowered, tax as without the code", () => {
    const base = {
      listingId: "l1",
      checkIn: "2027-03-10",
      checkOut: "2027-03-13",
      nightPrices: [
        { date: "2027-03-10", priceCents: 100_000 },
        { date: "2027-03-11", priceCents: 100_000 },
        { date: "2027-03-12", priceCents: 120_000 },
      ],
      cleaningFeeCents: 26_000,
      guests: { adults: 2, children: 0, infants: 0 },
      tax: { org: [{ id: "o1", effectiveFrom: "2026-01-01", rateCents: 2_000, minorsExemptUnder: 12, residentsExempt: false }], listing: [] },
      eurRateMicros: null,
    } as Parameters<typeof staySummary>[0];
    const without = staySummary(base);
    expect(without.touristTaxCents).toBe(12_000); // 2 adults × 3 nights × 20 MAD
    const withCode = staySummary({ ...base, discountCents: promoDiscount(rule(), without.stayCents) });
    expect(withCode.discountCents).toBe(32_000);
    expect(withCode.totalCents).toBe(without.totalCents - 32_000);
    expect(withCode.touristTaxCents).toBe(without.touristTaxCents);
    expect(withCode.grandTotalCents).toBe(without.grandTotalCents - 32_000);
  });
});

describe("conditions", () => {
  const ctx = { listingId: "a", nights: 3, today: "2027-03-01", uses: 0, guestUses: 0 };
  it("dates, home, length, uses, the guest's use, inactive", () => {
    expect(checkPromo(rule(), ctx)).toEqual({ ok: true });
    expect(checkPromo(rule({ active: false }), ctx)).toEqual({ ok: false, reason: "PROMO_UNKNOWN" });
    expect(checkPromo(rule({ validFrom: "2027-03-02" }), ctx)).toEqual({ ok: false, reason: "PROMO_NOT_YET" });
    expect(checkPromo(rule({ validUntil: "2027-02-28" }), ctx)).toEqual({ ok: false, reason: "PROMO_EXPIRED" });
    expect(checkPromo(rule({ validFrom: "2027-03-01", validUntil: "2027-03-01" }), ctx)).toEqual({ ok: true });
    expect(checkPromo(rule({ allListings: false, listingIds: ["b"] }), ctx)).toEqual({ ok: false, reason: "PROMO_LISTING" });
    expect(checkPromo(rule({ allListings: false, listingIds: ["a"] }), ctx)).toEqual({ ok: true });
    expect(checkPromo(rule({ minNights: 4 }), ctx)).toEqual({ ok: false, reason: "PROMO_MIN_NIGHTS" });
    expect(checkPromo(rule({ maxUses: 2 }), { ...ctx, uses: 2 })).toEqual({ ok: false, reason: "PROMO_USED_UP" });
    expect(checkPromo(rule({ oncePerGuest: true }), { ...ctx, guestUses: 1 })).toEqual({ ok: false, reason: "PROMO_ALREADY_USED" });
    expect(checkPromo(rule({ oncePerGuest: false }), { ...ctx, guestUses: 1 })).toEqual({ ok: true });
  });
});

describe("the staff's form", () => {
  const values = (v: Record<string, string>, listings: string[] = []) =>
    parsePromoForm(
      (k) => v[k] ?? "",
      (k) => (k === "listingIds" ? listings : []),
    );
  it("reads a percentage code and a fixed one", () => {
    expect(values({ code: "fidele", kind: "PERCENT", value: "12,5", minNights: "2", active: "on", oncePerGuest: "on" })).toEqual({
      ok: true,
      input: { code: "FIDELE", kind: "PERCENT", percentBps: 1_250, amountCents: null, validFrom: null, validUntil: null, minNights: 2, maxUses: null, oncePerGuest: true, allListings: true, listingIds: [], active: true, note: "" },
    });
    const fixed = values({ code: "MRE-2027", kind: "FIXED", value: "300", validFrom: "2027-01-01", validUntil: "2027-12-31", maxUses: "50", scope: "SOME" }, ["l1", "l1", "l2"]);
    expect(fixed.ok && fixed.input).toMatchObject({ amountCents: 30_000, percentBps: null, maxUses: 50, allListings: false, listingIds: ["l1", "l2"], active: false });
  });
  it("names the fields to correct", () => {
    expect(values({ code: "x", kind: "PERCENT", value: "150", validFrom: "2027-02-01", validUntil: "2027-01-01", minNights: "0", maxUses: "0", scope: "SOME" })).toEqual({
      ok: false,
      fields: ["code", "value", "validUntil", "minNights", "maxUses", "listings"],
    });
  });
});
