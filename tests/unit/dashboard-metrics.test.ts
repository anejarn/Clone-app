import { describe, expect, it } from "vitest";
import { amountInWindow, computeMetrics, formatBps, MAIN_SOURCES, nightsInWindow, perNight, ratioBps, summarizeReviews, type MetricsBooking } from "@/lib/dashboard/metrics";
import { computeSplit, PART_KEYS } from "@/lib/finance/split";
import { prng } from "../support/prng";

/** Dashboard indicators (Lot 8b): occupancy, ADR, RevPAR, revenue by source, reviews. Amounts in centimes. */

const stay = (over: Partial<MetricsBooking> = {}): MetricsBooking => ({
  listingId: "A",
  source: "DIRECT",
  status: "CONFIRMED",
  channelBlock: false,
  checkIn: "2026-11-10",
  checkOut: "2026-11-13",
  amounts: { grossCents: 330_000, cleaningCents: 30_000, platformFeeCents: 0 },
  ...over,
});
const november = { from: "2026-11-01", end: "2026-12-01" };
const metrics = (bookings: MetricsBooking[], listingIds = ["A"], w = november) => computeMetrics({ ...w, listingIds, bookings });

describe("nights and amounts inside a window", () => {
  it("counts the nights of a stay inside the window (checkOut excluded)", () => {
    expect(nightsInWindow("2026-10-30", "2026-11-02", "2026-11-01", "2026-12-01")).toBe(1);
    expect(nightsInWindow("2026-10-30", "2026-11-02", "2026-10-01", "2026-11-01")).toBe(2);
    expect(nightsInWindow("2026-11-30", "2026-12-01", "2026-11-01", "2026-12-01")).toBe(1);
    expect(nightsInWindow("2026-12-01", "2026-12-03", "2026-11-01", "2026-12-01")).toBe(0);
    expect(nightsInWindow("2026-10-01", "2026-10-05", "2026-11-01", "2026-12-01")).toBe(0);
  });

  it("a stay across two months: 2/3 in October, 1/3 in November, like the finance split's months", () => {
    const split = computeSplit({ source: "DIRECT", status: "CONFIRMED", channelBlock: false, checkIn: "2026-10-30", checkOut: "2026-11-02", totalCents: 100_000, cleaningFeeCents: 0, platformAmount: null }, { managementType: "MANAGED", commissionBps: 2000, cleaningBeneficiary: "SIGMA", commissionBase: "NET_EXCL_CLEANING", allocation: "NIGHTS", platformFeeBps: 0 });
    const oct = amountInWindow(100_000, "2026-10-30", "2026-11-02", "2026-10-01", "2026-11-01");
    const nov = amountInWindow(100_000, "2026-10-30", "2026-11-02", "2026-11-01", "2026-12-01");
    // The split shares each of its parts (commission, owner share…) by month, so its month's gross can differ from
    // the gross shared as one amount by a centime per part at most.
    split.months.forEach((m, i) => expect(Math.abs([oct, nov][i] - m.grossCents)).toBeLessThanOrEqual(PART_KEYS.length));
    expect(oct + nov).toBe(100_000);
    expect(oct).toBe(66_667);
  });

  it("adjoining windows add up to the whole amount, night by night (random stays and cuts)", () => {
    const { next: rand } = prng(8);
    for (let i = 0; i < 300; i++) {
      const start = Date.UTC(2026, 0, 1) + Math.floor(rand() * 400) * 86_400_000;
      const n = 1 + Math.floor(rand() * 45);
      const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
      const checkIn = iso(start);
      const checkOut = iso(start + n * 86_400_000);
      const amount = Math.floor(rand() * 5_000_000);
      const cut = iso(start + Math.floor(rand() * (n + 1)) * 86_400_000);
      const a = amountInWindow(amount, checkIn, checkOut, "2025-01-01", cut);
      const b = amountInWindow(amount, checkIn, checkOut, cut, "2028-01-01");
      expect(a + b).toBe(amount);
      let nightly = 0;
      for (let k = 0; k < n; k++) nightly += amountInWindow(amount, checkIn, checkOut, iso(start + k * 86_400_000), iso(start + (k + 1) * 86_400_000));
      expect(nightly).toBe(amount);
    }
  });

  it("0 outside the stay and for a zero amount", () => {
    expect(amountInWindow(50_000, "2026-11-10", "2026-11-13", "2026-12-01", "2027-01-01")).toBe(0);
    expect(amountInWindow(0, "2026-11-10", "2026-11-13", "2026-11-01", "2026-12-01")).toBe(0);
  });
});

describe("ratios never divide by zero", () => {
  it("ratioBps and perNight are null without a denominator", () => {
    expect(ratioBps(5, 0)).toBeNull();
    expect(perNight(100_000, 0)).toBeNull();
    expect(ratioBps(1, 3)).toBe(3333);
    expect(ratioBps(2, 3)).toBe(6667);
    expect(perNight(100_000, 3)).toBe(33_333);
    expect(perNight(5, 2)).toBe(3); // half a centime rounds away from zero
  });

  it("formats basis points as a French percentage", () => {
    expect(formatBps(7350)).toBe("73,5 %");
    expect(formatBps(10_000)).toBe("100,0 %");
    expect(formatBps(null)).toBe("—");
  });
});

describe("occupancy, ADR, RevPAR", () => {
  it("one home, one 3-night stay in November: 3/30 nights, ADR and RevPAR on the accommodation (cleaning excluded)", () => {
    const m = metrics([stay()]);
    expect(m).toMatchObject({ days: 30, homes: 1, capacityNights: 30, availableNights: 30, soldNights: 3, nightsWithoutAmount: 0, revenueCents: 300_000, grossCents: 330_000, occupancyBps: 1000, adrCents: 100_000, revparCents: 10_000 });
  });

  it("empty period (no stay): 0 % occupancy, no ADR, 0 RevPAR", () => {
    const m = metrics([]);
    expect(m).toMatchObject({ soldNights: 0, revenueCents: 0, occupancyBps: 0, adrCents: null, revparCents: 0, availableNights: 30 });
    expect(m.bySource.map((s) => s.source)).toEqual([...MAIN_SOURCES]);
    expect(m.bySource.every((s) => s.soldNights === 0 && s.shareBps === null && s.adrCents === null)).toBe(true);
  });

  it("no home at all (or a zero-length window): everything null, nothing divides by zero", () => {
    const none = metrics([stay()], []);
    expect(none).toMatchObject({ homes: 0, capacityNights: 0, availableNights: 0, soldNights: 0, occupancyBps: null, adrCents: null, revparCents: null });
    const zero = metrics([stay()], ["A"], { from: "2026-11-10", end: "2026-11-10" });
    expect(zero).toMatchObject({ days: 0, availableNights: 0, occupancyBps: null, revparCents: null, adrCents: null });
  });

  it("a stay across two months counts per night in each month", () => {
    const b = stay({ checkIn: "2026-10-30", checkOut: "2026-11-02", amounts: { grossCents: 300_000, cleaningCents: 0, platformFeeCents: 0 } });
    const oct = metrics([b], ["A"], { from: "2026-10-01", end: "2026-11-01" });
    const nov = metrics([b]);
    expect(oct).toMatchObject({ days: 31, soldNights: 2, revenueCents: 200_000, adrCents: 100_000 });
    expect(nov).toMatchObject({ days: 30, soldNights: 1, revenueCents: 100_000, adrCents: 100_000 });
  });

  it("cleaning is split by night too and taken out of the accommodation revenue", () => {
    const b = stay({ checkIn: "2026-10-31", checkOut: "2026-11-02", amounts: { grossCents: 230_001, cleaningCents: 30_001, platformFeeCents: 10_001 } });
    const oct = metrics([b], ["A"], { from: "2026-10-01", end: "2026-11-01" });
    const nov = metrics([b]);
    expect(oct.grossCents + nov.grossCents).toBe(230_001);
    expect(oct.revenueCents + nov.revenueCents).toBe(200_000);
    expect(oct.platformFeeCents + nov.platformFeeCents).toBe(10_001);
  });

  it("cancelled bookings sell nothing; what was kept of them is shown apart", () => {
    const m = metrics([stay(), stay({ checkIn: "2026-11-20", checkOut: "2026-11-22", status: "CANCELLED", amounts: { grossCents: 50_000, cleaningCents: 0, platformFeeCents: 0 } }), stay({ checkIn: "2026-11-24", checkOut: "2026-11-26", status: "CANCELLED", amounts: null })]);
    expect(m).toMatchObject({ soldNights: 3, revenueCents: 300_000, adrCents: 100_000, occupancyBps: 1000, cancelledRetainedCents: 50_000 });
  });

  it("owner-blocked nights are taken out of the available nights (and are not sold)", () => {
    const m = metrics([stay(), stay({ source: "OWNER", checkIn: "2026-11-20", checkOut: "2026-11-30", amounts: null })]);
    expect(m).toMatchObject({ capacityNights: 30, ownerBlockedNights: 10, availableNights: 20, soldNights: 3, occupancyBps: 1500, revparCents: 15_000, adrCents: 100_000 });
    // A cancelled owner block frees its nights again.
    expect(metrics([stay({ source: "OWNER", status: "CANCELLED", amounts: null })])).toMatchObject({ ownerBlockedNights: 0, availableNights: 30 });
  });

  it("a whole month blocked by the owner: no available night, ratios null", () => {
    const m = metrics([stay({ source: "OWNER", checkIn: "2026-10-25", checkOut: "2026-12-05", amounts: null })]);
    expect(m).toMatchObject({ ownerBlockedNights: 30, availableNights: 0, occupancyBps: null, revparCents: null, adrCents: null });
  });

  it("a platform « Not available » block is unavailable too, unless an amount was typed on its split (then it is a stay)", () => {
    expect(metrics([stay({ source: "AIRBNB", channelBlock: true, amounts: null })])).toMatchObject({ platformBlockedNights: 3, availableNights: 27, soldNights: 0 });
    expect(metrics([stay({ source: "AIRBNB", channelBlock: true })])).toMatchObject({ platformBlockedNights: 0, availableNights: 30, soldNights: 3, revenueCents: 300_000 });
  });

  it("nights without an amount count in the occupancy, not in the revenue nor in the ADR's nights", () => {
    const m = metrics([stay(), stay({ source: "BOOKING", checkIn: "2026-11-20", checkOut: "2026-11-25", amounts: null })]);
    expect(m).toMatchObject({ soldNights: 8, nightsWithoutAmount: 5, revenueCents: 300_000, adrCents: 100_000, occupancyBps: 2667, revparCents: 10_000 });
    const booking = m.bySource.find((s) => s.source === "BOOKING")!;
    expect(booking).toMatchObject({ soldNights: 5, nightsWithoutAmount: 5, revenueCents: 0, adrCents: null, shareBps: 0 });
  });

  it("two homes: capacity adds up; bookings of homes not asked for are ignored", () => {
    const m = metrics([stay(), stay({ listingId: "B", checkIn: "2026-11-01", checkOut: "2026-11-04" }), stay({ listingId: "Z" })], ["A", "B"]);
    expect(m).toMatchObject({ homes: 2, capacityNights: 60, availableNights: 60, soldNights: 6, revenueCents: 600_000, occupancyBps: 1000, revparCents: 10_000 });
    expect(m.byListing.map((r) => [r.listingId, r.soldNights, r.occupancyBps])).toEqual([
      ["A", 3, 1000],
      ["B", 3, 1000],
    ]);
    const onlyA = metrics([stay(), stay({ listingId: "B" })], ["A"]);
    expect(onlyA).toMatchObject({ homes: 1, soldNights: 3 });
  });

  it("revenue by source: nights, revenue, share, ADR, platform fees; main sources always listed, the others when present", () => {
    const m = metrics(
      [
        stay(),
        stay({ source: "AIRBNB", checkIn: "2026-11-14", checkOut: "2026-11-16", amounts: { grossCents: 260_000, cleaningCents: 20_000, platformFeeCents: 36_000 } }),
        stay({ source: "EXPEDIA", checkIn: "2026-11-20", checkOut: "2026-11-21", amounts: { grossCents: 60_000, cleaningCents: 0, platformFeeCents: 9_000 } }),
      ],
      ["A"],
    );
    expect(m.bySource.map((s) => s.source)).toEqual(["DIRECT", "AIRBNB", "BOOKING", "AGODA", "TRIPCOM", "EXPEDIA"]);
    const by = Object.fromEntries(m.bySource.map((s) => [s.source, s]));
    expect(by.DIRECT).toMatchObject({ soldNights: 3, revenueCents: 300_000, adrCents: 100_000, platformFeeCents: 0, shareBps: 5000 });
    expect(by.AIRBNB).toMatchObject({ soldNights: 2, revenueCents: 240_000, adrCents: 120_000, platformFeeCents: 36_000, shareBps: 4000 });
    expect(by.EXPEDIA).toMatchObject({ soldNights: 1, revenueCents: 60_000, shareBps: 1000 });
    expect(m.bySource.reduce((s, r) => s + r.revenueCents, 0)).toBe(m.revenueCents);
    expect(m.bySource.reduce((s, r) => s + r.soldNights, 0)).toBe(m.soldNights);
    expect(m).toMatchObject({ revenueCents: 600_000, platformFeeCents: 45_000, adrCents: 100_000 });
  });

  it("a stay that started before and ends after the period counts only the period's nights", () => {
    const m = metrics([stay({ checkIn: "2026-10-20", checkOut: "2026-12-10", amounts: { grossCents: 5_100_000, cleaningCents: 0, platformFeeCents: 0 } })]);
    expect(m).toMatchObject({ soldNights: 30, revenueCents: 3_000_000, occupancyBps: 10_000, adrCents: 100_000, revparCents: 100_000 });
  });
});

describe("reviews summary", () => {
  it("count, average in hundredths, distribution from 5 to 1", () => {
    expect(summarizeReviews([{ rating: 5, count: 3 }, { rating: 4, count: 1 }, { rating: 2, count: 1 }])).toEqual({
      count: 5,
      averageHundredths: 420,
      distribution: [
        { rating: 5, count: 3 },
        { rating: 4, count: 1 },
        { rating: 3, count: 0 },
        { rating: 2, count: 1 },
        { rating: 1, count: 0 },
      ],
    });
    expect(summarizeReviews([{ rating: 5, count: 2 }, { rating: 4, count: 1 }]).averageHundredths).toBe(467);
  });

  it("no review: count 0, no average (empty state)", () => {
    expect(summarizeReviews([])).toMatchObject({ count: 0, averageHundredths: null });
    expect(summarizeReviews([{ rating: 0, count: 3 }, { rating: 6, count: 1 }, { rating: 4, count: 0 }])).toMatchObject({ count: 0, averageHundredths: null });
  });
});
