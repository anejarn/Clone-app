import { describe, expect, it } from "vitest";
import { nightLabel, nightOfLabel, nightValue, sortNightLines } from "@/lib/channels/price-reminders";
import { effectiveMinNights, nightPrice, priceCalendar, priceStay, type PricedListing, type PricingRule } from "@/lib/pricing";
import {
  applyDailyCap,
  boundsError,
  changeBps,
  clampPrice,
  combine,
  DEFAULT_REVENUE_PARAMS,
  eventCoversNight,
  isChange,
  isolatedGaps,
  monthWindows,
  monthlyReport,
  nightsFrom,
  occupancyWindow,
  paramErrors,
  parseReasons,
  pickEvent,
  PROVISIONAL_EVENTS,
  suggestNight,
  type NightContext,
  type RevenueEventInput,
  type RevenueParams,
} from "@/lib/revenue";
import { bpsToSignedPercent, parseParamsForm, signedDirhamsToCentimes, signedPercentToBps } from "@/lib/revenue/form";

/** Gestion des revenus (lib/revenue/): money, so every rule is pinned down here. Dates are fixed: no clock. */

const B = { floorCents: 50_000, ceilingCents: 300_000 };
const P: RevenueParams = { ...DEFAULT_REVENUE_PARAMS };
const ctx = (over: Partial<NightContext> = {}): NightContext => ({
  night: "2027-03-15",
  referenceCents: 100_000,
  leadDays: 30,
  occupancyBps: 6_000,
  gapLength: null,
  minNights: 3,
  events: [],
  ...over,
});
const ev = (id: string, adjustment: RevenueEventInput["adjustment"], over: Partial<RevenueEventInput> = {}): RevenueEventInput => ({
  id,
  name: `Ev ${id}`,
  startDate: "2027-03-10",
  endDate: "2027-03-20",
  adjustment,
  toVerify: false,
  ...over,
});

describe("combine: Σ percentages, then fixed amounts, one rounding to the dirham", () => {
  it("adds percentages and rounds half up to the whole dirham", () => {
    expect(combine(100_000, 1_500 - 1_000, 0)).toBe(105_000);
    // 1 234,56 × 1,10 = 1 358,016 → 1 358 MAD
    expect(combine(123_456, 1_000, 0)).toBe(135_800);
    // 999,50 MAD exactly → 1 000 (half up)
    expect(combine(99_950, 0, 0)).toBe(100_000);
    expect(combine(99_949, 0, 0)).toBe(99_900);
  });
  it("adds fixed amounts after the percentage, before rounding", () => {
    // 1 000 × 1,1 + 300 = 1 400
    expect(combine(100_000, 1_000, 30_000)).toBe(140_000);
    expect(combine(100_000, 0, -25_050)).toBe(75_000); // 749,50 → 750
  });
  it("keeps Σbps within −90 % … +500 % and never goes negative", () => {
    expect(combine(100_000, -20_000, 0)).toBe(10_000);
    expect(combine(100_000, 90_000, 0)).toBe(600_000);
    expect(combine(10_000, 0, -50_000)).toBe(0);
  });
  it("only integers come out", () => {
    for (const r of [1, 99, 12_345, 987_654]) for (const b of [-8_999, -333, 0, 777, 12_345]) expect(Number.isInteger(combine(r, b, 0))).toBe(true);
  });
});

describe("clampPrice and bounds", () => {
  it("clamps to [floor, ceiling] and never under 1 MAD", () => {
    expect(clampPrice(10_000, B)).toBe(50_000);
    expect(clampPrice(900_000, B)).toBe(300_000);
    expect(clampPrice(120_000, B)).toBe(120_000);
    expect(clampPrice(0, { floorCents: 0, ceilingCents: 10 })).toBe(100);
  });
  it("validates floor ≤ ceiling, ≥ 1 MAD", () => {
    expect(boundsError(B)).toBeNull();
    expect(boundsError({ floorCents: 50, ceilingCents: 100 })).toMatch(/1 MAD/);
    expect(boundsError({ floorCents: 2_000, ceilingCents: 1_000 })).toMatch(/inférieur/);
    expect(boundsError({ floorCents: 1.5, ceilingCents: 1_000 })).toMatch(/invalides/);
  });
});

describe("events", () => {
  it("picks the event moving the price the most; ties by start, name, id", () => {
    const a = ev("a", { type: "PERCENT", bps: 1_000 });
    const b = ev("b", { type: "FIXED", cents: 15_000 });
    const c = ev("c", { type: "PERCENT", bps: -2_000 });
    expect(pickEvent(100_000, [a, b])!.id).toBe("b");
    expect(pickEvent(100_000, [a, b, c])!.id).toBe("c");
    const early = ev("z", { type: "PERCENT", bps: 1_000 }, { startDate: "2027-03-01" });
    expect(pickEvent(100_000, [a, early])!.id).toBe("z");
    expect(pickEvent(100_000, [])).toBeNull();
  });
  it("covers its nights, both ends included", () => {
    const e = ev("a", { type: "PERCENT", bps: 1 });
    expect(eventCoversNight(e, "2027-03-10")).toBe(true);
    expect(eventCoversNight(e, "2027-03-20")).toBe(true);
    expect(eventCoversNight(e, "2027-03-21")).toBe(false);
  });
  it("don't add up: one event per night, the others named", () => {
    const s = suggestNight(ctx({ events: [ev("a", { type: "PERCENT", bps: 1_000 }), ev("b", { type: "PERCENT", bps: 2_000 })] }), P, B);
    expect(s.suggestedCents).toBe(120_000);
    expect(s.reasons[0].label).toContain("Ev b");
    expect(s.reasons[0].label).toContain("1 autre non cumulé");
  });
  it("a 0 % placeholder changes nothing; « à vérifier » is said", () => {
    expect(suggestNight(ctx({ events: [ev("a", { type: "PERCENT", bps: 0 })] }), P, B)).toMatchObject({ suggestedCents: 100_000, reasons: [] });
    expect(suggestNight(ctx({ events: [ev("a", { type: "PERCENT", bps: 500 }, { toVerify: true })] }), P, B).reasons[0].label).toContain("à vérifier");
  });
  it("the provisional list is well formed (2027, Ramadan and Aïds to check, World Cup 2030 placeholders)", () => {
    for (const e of PROVISIONAL_EVENTS) {
      expect(e.startDate <= e.endDate).toBe(true);
      expect(e.name.length).toBeGreaterThanOrEqual(2);
    }
    const religious = PROVISIONAL_EVENTS.filter((e) => e.category === "RELIGIOUS");
    expect(religious.map((e) => e.name)).toEqual(expect.arrayContaining(["Ramadan", "Aïd al-Fitr", "Aïd al-Adha"]));
    expect(religious.every((e) => e.toVerify)).toBe(true);
    expect(PROVISIONAL_EVENTS.some((e) => e.category === "SPORT" && e.startDate.startsWith("2030"))).toBe(true);
    for (const country of ["France", "Espagne", "Belgique"]) expect(PROVISIONAL_EVENTS.some((e) => e.name.includes(country))).toBe(true);
  });
});

describe("suggestNight: order and combination", () => {
  it("no adjustment: the reference price, clamped, not rounded", () => {
    expect(suggestNight(ctx({ referenceCents: 123_456 }), P, B)).toMatchObject({ suggestedCents: 123_456, reasons: [], suggestedMinNights: null });
    expect(suggestNight(ctx({ referenceCents: 20_000 }), P, B).suggestedCents).toBe(50_000);
  });
  it("lists the reasons in order: event, occupancy, lead time, gap", () => {
    const s = suggestNight(ctx({ leadDays: 3, occupancyBps: 9_000, gapLength: 2, events: [ev("a", { type: "PERCENT", bps: 2_000 })] }), P, B);
    expect(s.reasons.map((r) => r.code)).toEqual(["EVENT", "HIGH_OCCUPANCY", "LAST_MINUTE", "GAP"]);
    // +20 + 10 − 15 − 15 = 0 % → 1 000
    expect(s.suggestedCents).toBe(100_000);
    expect(s.suggestedMinNights).toBe(2);
  });
  it("occupancy: high, low, in between, none, and only within its horizon", () => {
    expect(suggestNight(ctx({ occupancyBps: 8_000 }), P, B).suggestedCents).toBe(110_000);
    expect(suggestNight(ctx({ occupancyBps: 4_000 }), P, B).suggestedCents).toBe(90_000);
    expect(suggestNight(ctx({ occupancyBps: 5_000 }), P, B).reasons).toEqual([]);
    expect(suggestNight(ctx({ occupancyBps: null }), P, B).reasons).toEqual([]);
    expect(suggestNight(ctx({ occupancyBps: 9_000, leadDays: 60 }), P, B).reasons).toEqual([]);
  });
  it("lead time: last minute below lastMinuteDays, far future from farFutureDays", () => {
    expect(suggestNight(ctx({ leadDays: 0 }), P, B).reasons[0].label).toContain("ce soir");
    expect(suggestNight(ctx({ leadDays: 6 }), P, B).suggestedCents).toBe(85_000);
    expect(suggestNight(ctx({ leadDays: 7 }), P, B).reasons).toEqual([]);
    expect(suggestNight(ctx({ leadDays: 120, occupancyBps: null }), P, B).suggestedCents).toBe(110_000);
    expect(suggestNight(ctx({ leadDays: 0 }), { ...P, lastMinuteDays: 0 }, B).reasons).toEqual([]);
  });
  it("gap: discount and min stay lowered only when the gap is shorter than the minimum", () => {
    expect(suggestNight(ctx({ gapLength: 1 }), P, B)).toMatchObject({ suggestedCents: 85_000, suggestedMinNights: 1 });
    expect(suggestNight(ctx({ gapLength: 2, minNights: 2 }), P, B)).toMatchObject({ suggestedCents: 85_000, suggestedMinNights: null });
    expect(suggestNight(ctx({ gapLength: 2 }), { ...P, gapMinStay: false }, B).suggestedMinNights).toBeNull();
    expect(suggestNight(ctx({ gapLength: 3 }), P, B).reasons).toEqual([]);
    // Min stay only, no discount: price unchanged.
    expect(suggestNight(ctx({ gapLength: 1 }), { ...P, gapAdjBps: 0 }, B)).toMatchObject({ suggestedCents: 100_000, suggestedMinNights: 1 });
  });
  it("clamps last and says so", () => {
    const low = suggestNight(ctx({ referenceCents: 55_000, leadDays: 1, occupancyBps: 1_000 }), P, B);
    expect(low.suggestedCents).toBe(50_000);
    expect(low.reasons.at(-1)!.code).toBe("FLOOR");
    const high = suggestNight(ctx({ referenceCents: 290_000, events: [ev("a", { type: "PERCENT", bps: 5_000 })] }), P, B);
    expect(high.suggestedCents).toBe(300_000);
    expect(high.reasons.at(-1)!.code).toBe("CEILING");
  });
  it("fixed event amounts add after the percentages", () => {
    const s = suggestNight(ctx({ leadDays: 2, events: [ev("a", { type: "FIXED", cents: 30_000 })] }), P, B);
    // 1 000 × 0,85 + 300 = 1 150
    expect(s.suggestedCents).toBe(115_000);
  });
});

describe("applyDailyCap (automatic mode)", () => {
  it("moves by at most cap % of the current price, rounded down to the dirham", () => {
    expect(applyDailyCap(100_000, 150_000, 1_000, B)).toBe(110_000);
    expect(applyDailyCap(100_000, 60_000, 1_000, B)).toBe(90_000);
    expect(applyDailyCap(100_000, 105_000, 1_000, B)).toBe(105_000);
    // 1 234,56 × 10 % = 123,456 → 123 MAD
    expect(applyDailyCap(123_456, 200_000, 1_000, B)).toBe(135_756);
  });
  it("moves at least 1 MAD, and the bounds win over the cap", () => {
    expect(applyDailyCap(1_000, 5_000, 100, { floorCents: 100, ceilingCents: 10_000 })).toBe(1_100);
    expect(applyDailyCap(30_000, 60_000, 1_000, B)).toBe(50_000);
    expect(applyDailyCap(400_000, 100_000, 1_000, B)).toBe(300_000);
  });
  it("converges toward the target over days, never past it", () => {
    let p = 100_000;
    for (let i = 0; i < 10; i++) p = applyDailyCap(p, 150_000, 1_000, B);
    expect(p).toBe(150_000);
  });
});

describe("isolated gaps", () => {
  const nights = nightsFrom("2027-03-01", "2027-03-12");
  it("finds free runs of at most N nights between two booked nights", () => {
    const booked = new Set(["2027-03-02", "2027-03-03", "2027-03-05", "2027-03-08"]);
    const g = isolatedGaps(nights, booked, 2);
    expect([...g.entries()]).toEqual([
      ["2027-03-04", 1],
      ["2027-03-06", 2],
      ["2027-03-07", 2],
    ]);
  });
  it("ignores runs touching either end and longer runs; 0 turns it off", () => {
    const booked = new Set(["2027-03-03", "2027-03-07"]);
    expect(isolatedGaps(nights, booked, 2).size).toBe(0);
    expect(isolatedGaps(nights, booked, 3).get("2027-03-05")).toBe(3);
    expect(isolatedGaps(nights, new Set(["2027-03-02", "2027-03-04"]), 0).size).toBe(0);
  });
});

describe("helpers", () => {
  it("occupancy window centered on the night", () => {
    expect(occupancyWindow("2027-03-15", 14)).toEqual({ from: "2027-03-08", end: "2027-03-22" });
    expect(occupancyWindow("2027-03-01", 3)).toEqual({ from: "2027-02-28", end: "2027-03-03" });
  });
  it("isChange, changeBps, parseReasons", () => {
    expect(isChange(100, 2, 100, 2)).toBe(false);
    expect(isChange(100, 2, 101, 2)).toBe(true);
    expect(isChange(100, 3, 100, 2)).toBe(true);
    expect(changeBps(100_000, 85_000)).toBe(-1_500);
    expect(changeBps(0, 5)).toBe(0);
    expect(parseReasons([{ code: "GAP", label: "x" }, { nope: 1 }, "s"])).toEqual([{ code: "GAP", label: "x" }]);
    expect(parseReasons(null)).toEqual([]);
  });
  it("parameters: bounds and consistency", () => {
    expect(paramErrors(P)).toEqual([]);
    expect(paramErrors({ ...P, lowOccupancyBps: 9_000 })).toContain("lowOccupancyBps");
    expect(paramErrors({ ...P, farFutureDays: 5 })).toContain("farFutureDays");
    expect(paramErrors({ ...P, horizonDays: 1_000 })).toContain("horizonDays");
  });
  it("form: signed percentages and amounts", () => {
    expect(signedPercentToBps("-15")).toBe(-1_500);
    expect(signedPercentToBps("−7,5")).toBe(-750);
    expect(signedPercentToBps("+10")).toBe(1_000);
    expect(signedPercentToBps("abc")).toBeNull();
    expect(signedDirhamsToCentimes("-300")).toBe(-30_000);
    expect(bpsToSignedPercent(-1_550)).toBe("-15,5");
    const fields: Record<string, string> = { ...Object.fromEntries(Object.entries(P).map(([k, v]) => [k, typeof v === "number" ? (k.endsWith("Bps") ? bpsToSignedPercent(v) : String(v)) : ""])), occupancyScope: "HOME", gapMinStay: "on" };
    const r = parseParamsForm((k) => fields[k] ?? "");
    expect(r).toEqual({ ok: true, params: P });
    expect(parseParamsForm((k) => (k === "gapAdjBps" ? "-95" : (fields[k] ?? "")))).toEqual({ ok: false, fields: ["gapAdjBps"] });
  });
});

describe("engine: a revenue price of a night (Lot 12)", () => {
  const L: PricedListing = { id: "l1", priceCents: 100_000, cleaningFeeCents: 0, minNights: 3 };
  const season: PricingRule = { id: "s", kind: "SEASON", name: "Haute", startDate: "2027-03-01", endDate: "2027-03-31", recurring: false, adjustment: { type: "PERCENT", bps: 2_000 }, minNights: 4, priority: 100, listingIds: [L.id], createdAt: "2026-01-01T00:00:00.000Z" };
  const revenue = (night: string, cents: number, cap: number | null): PricingRule => ({
    id: `revenue:${night}`,
    kind: "EVENT",
    name: "Gestion des revenus",
    startDate: night,
    endDate: night,
    recurring: false,
    adjustment: { type: "FIXED", cents },
    minNights: null,
    priority: 101,
    listingIds: [L.id],
    createdAt: "2025-01-01T00:00:00.000Z",
    minNightsCap: cap,
  });
  it("wins over every season and event", () => {
    expect(nightPrice(L, [season, revenue("2027-03-10", 99_900, null)], "2027-03-10").priceCents).toBe(99_900);
    expect(nightPrice(L, [season, revenue("2027-03-10", 99_900, null)], "2027-03-11").priceCents).toBe(120_000);
  });
  it("lowers the minimum stay only when every night of the stay is capped", () => {
    const rules = [season, revenue("2027-03-10", 90_000, 2), revenue("2027-03-11", 90_000, 2)];
    expect(effectiveMinNights(L, rules, "2027-03-10", "2027-03-12")).toBe(2);
    expect(effectiveMinNights(L, rules, "2027-03-10", "2027-03-13")).toBe(4);
    expect(priceStay(L, rules, "2027-03-10", "2027-03-12")).toMatchObject({ stayCents: 180_000, minNights: 2 });
    expect(priceCalendar(L, rules, "2027-03-10", 3).map((d) => d.minNights)).toEqual([2, 2, 4]);
  });
  it("without caps, the minimum stay is unchanged", () => {
    expect(effectiveMinNights(L, [season], "2027-02-27", "2027-03-02")).toBe(4);
    expect(effectiveMinNights(L, [season], "2027-02-20", "2027-02-22")).toBe(3);
  });
});

describe("prix à reporter: one line a night", () => {
  it("labels, values and order", () => {
    expect(nightLabel("2027-03-05")).toBe("Nuit du 05/03/2027");
    expect(nightOfLabel("Nuit du 05/03/2027")).toBe("2027-03-05");
    expect(nightOfLabel("Prix")).toBeNull();
    expect(nightValue(120_000, null).replace(/\s/g, " ")).toBe("1 200 MAD");
    expect(nightValue(85_050, 1).replace(/\s/g, " ")).toBe("850,50 MAD · séjour minimum 1 nuit");
    const lines = sortNightLines([nightLabel("2027-04-01"), nightLabel("2026-12-31"), nightLabel("2027-03-05")].map((label) => ({ label, before: "a", after: "b" })));
    expect(lines.map((l) => l.label)).toEqual(["Nuit du 31/12/2026", "Nuit du 05/03/2027", "Nuit du 01/04/2027"]);
  });
});

describe("monthly report", () => {
  const booking = (checkIn: string, checkOut: string, gross: number | null, source: "DIRECT" | "OWNER" = "DIRECT") => ({
    listingId: "h",
    source,
    status: "CONFIRMED" as const,
    channelBlock: false,
    checkIn,
    checkOut,
    amounts: gross === null ? null : { grossCents: gross, cleaningCents: 0, platformFeeCents: 0 },
  });
  it("month windows, oldest first, across a year end", () => {
    expect(monthWindows("2027-02", 3).map((w) => [w.month, w.from, w.end])).toEqual([
      ["2026-12", "2026-12-01", "2027-01-01"],
      ["2027-01", "2027-01-01", "2027-02-01"],
      ["2027-02", "2027-02-01", "2027-03-01"],
    ]);
  });
  it("RevPAR, ADR, occupancy, vs previous month and same month last year", () => {
    const rows = monthlyReport({
      listingId: "h",
      lastMonth: "2027-03",
      months: 2,
      bookings: [booking("2026-03-01", "2026-03-11", 310_000), booking("2027-02-01", "2027-02-08", 280_000), booking("2027-03-01", "2027-03-11", 620_000), booking("2027-03-20", "2027-03-25", null, "OWNER")],
      accepted: new Map([["2027-03", { accepted: 4, automatic: 1 }]]),
    });
    expect(rows.map((r) => r.month)).toEqual(["2027-02", "2027-03"]);
    const [feb, mar] = rows;
    expect(feb).toMatchObject({ availableNights: 28, soldNights: 7, occupancyBps: 2_500, adrCents: 40_000, revparCents: 10_000, revparLastYearCents: null, revparVsLastYearBps: null });
    // March: 31 − 5 owner nights = 26 available; 6 200 / 26 = 238,46 MAD
    expect(mar).toMatchObject({ availableNights: 26, soldNights: 10, adrCents: 62_000, revparCents: 23_846, revparLastYearCents: 10_000, accepted: { accepted: 4, automatic: 1 } });
    expect(mar.revparVsPreviousBps).toBe(13_846);
    expect(mar.revparVsLastYearBps).toBe(13_846);
  });
});
