import { describe, expect, it } from "vitest";
import {
  checkObservation,
  comparables,
  DisabledMarketProvider,
  HttpMarketProvider,
  marketProviderFromEnv,
  marketPull,
  marketSignal,
  marketSignalErrors,
  marketStats,
  marketSummary,
  median,
  parseDay,
  parseMarketCsv,
  parseOccupied,
  parsePrice,
  splitCsvLine,
  statsOf,
  type MarketObservation,
} from "@/lib/market";
import { DEFAULT_REVENUE_PARAMS, suggestNight, type NightContext, type RevenueParams } from "@/lib/revenue";

/** Market data (V2-4, lib/market/): statistics, CSV, the signal and how it moves a suggestion. Money: pinned down. */

const obs = (neighbourhood: string, bedrooms: number, date: string, priceCents: number, occupied: boolean): MarketObservation => ({ neighbourhood, bedrooms, date, priceCents, occupied });

describe("statistics", () => {
  it("median: middle value, or the two middle ones averaged half up", () => {
    expect(median([])).toBeNull();
    expect(median([300])).toBe(300);
    expect(median([500, 100, 300])).toBe(300);
    expect(median([100, 200])).toBe(150);
    expect(median([100, 201])).toBe(151); // 150,5 → 151
    expect(median([100_000, 120_001, 90_000, 150_000])).toBe(110_001); // (100 000 + 120 001) / 2 = 110 000,5
  });

  it("occupancy in basis points, rounded half up; empty → nulls", () => {
    expect(statsOf([])).toEqual({ samples: 0, medianCents: null, occupancyBps: null });
    const s = statsOf([obs("gueliz", 2, "2027-03-01", 100_000, true), obs("gueliz", 2, "2027-03-01", 120_000, false), obs("gueliz", 2, "2027-03-02", 140_000, true)]);
    expect(s).toEqual({ samples: 3, medianCents: 120_000, occupancyBps: 6_667 }); // 2/3 = 66,666… %
  });

  it("comparables: same neighbourhood and bedrooms, within ± windowDays of the night", () => {
    const all = [
      obs("gueliz", 2, "2027-03-07", 1, true),
      obs("gueliz", 2, "2027-03-10", 2, true),
      obs("gueliz", 2, "2027-03-13", 3, true),
      obs("gueliz", 2, "2027-03-14", 4, true),
      obs("gueliz", 3, "2027-03-10", 5, true),
      obs("medina", 2, "2027-03-10", 6, true),
    ];
    expect(comparables(all, { neighbourhood: "gueliz", bedrooms: 2, night: "2027-03-10", windowDays: 3 }).map((o) => o.priceCents)).toEqual([1, 2, 3]);
    expect(comparables(all, { neighbourhood: "gueliz", bedrooms: 2, night: "2027-03-10", windowDays: 0 }).map((o) => o.priceCents)).toEqual([2]);
    expect(marketStats(all, { neighbourhood: "medina", bedrooms: 2, night: "2027-03-10", windowDays: 3 })).toEqual({ samples: 1, medianCents: 6, occupancyBps: 10_000 });
  });

  it("summary by neighbourhood, bedrooms and month, sorted", () => {
    const rows = marketSummary([obs("medina", 1, "2027-04-02", 50_000, false), obs("gueliz", 2, "2027-03-02", 80_000, true), obs("gueliz", 2, "2027-03-20", 100_000, false), obs("gueliz", 2, "2027-04-01", 90_000, true)]);
    expect(rows.map((r) => `${r.neighbourhood}|${r.bedrooms}|${r.month}|${r.stats.samples}|${r.stats.medianCents}|${r.stats.occupancyBps}`)).toEqual([
      "gueliz|2|2027-03|2|90000|5000",
      "gueliz|2|2027-04|1|90000|10000",
      "medina|1|2027-04|1|50000|0",
    ]);
  });
});

describe("CSV import", () => {
  it("parses cells, prices, days and booked flags", () => {
    expect(splitCsvLine('a;"b;c";"d ""e"""', ";")).toEqual(["a", "b;c", 'd "e"']);
    expect(parsePrice("1 250,50")).toBe(125_050);
    expect(parsePrice("1,250.5")).toBe(125_050);
    expect(parsePrice("1.250,5")).toBe(125_050);
    expect(parsePrice("900 MAD")).toBe(90_000);
    expect(parsePrice("-5")).toBeNull();
    expect(parsePrice("abc")).toBeNull();
    expect(parseDay("2027-02-29")).toBeNull();
    expect(parseDay("28/02/2027")).toBe("2027-02-28");
    expect(parseDay("2027-03-01")).toBe("2027-03-01");
    expect(parseOccupied("Oui")).toBe(true);
    expect(parseOccupied("0")).toBe(false);
    expect(parseOccupied("peut-être")).toBeNull();
  });

  it("reads a French file with a semicolon, reports bad lines, skips them", () => {
    const r = parseMarketCsv(["Quartier;Chambres;Date;Prix;Occupé;Ref", "Guéliz;2;2027-03-01;1 200;oui;A1", "Guéliz;x;2027-03-01;1 200;oui;A2", "Médina;1;31/02/2027;800;non;A3", "Médina;1;01/03/2027;800;non;A3", ""].join("\n"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.rows).toEqual([
      { ref: "A1", neighbourhood: "gueliz", bedrooms: 2, date: "2027-03-01", priceCents: 120_000, occupied: true },
      { ref: "A3", neighbourhood: "medina", bedrooms: 1, date: "2027-03-01", priceCents: 80_000, occupied: false },
    ]);
    expect(r.errors).toEqual([
      { line: 3, field: "bedrooms", code: "INVALID" },
      { line: 4, field: "date", code: "INVALID" },
    ]);
  });

  it("an English file without ref: rows numbered within neighbourhood, bedrooms and night (a re-import replaces them)", () => {
    const text = "neighbourhood,bedrooms,night,price,occupied\nHivernage,3,2027-05-01,2000,1\nHivernage,3,2027-05-01,2500,0\nHivernage,3,2027-05-02,2100,1\n";
    const r = parseMarketCsv(text);
    expect(r.ok && r.rows.map((x) => x.ref)).toEqual(["hivernage-3-1", "hivernage-3-2", "hivernage-3-1"]);
    const again = parseMarketCsv(text);
    expect(again.ok && again.rows.map((x) => `${x.ref}|${x.date}`)).toEqual(r.ok ? r.rows.map((x) => `${x.ref}|${x.date}`) : []);
  });

  it("refuses a file without the required columns, an empty one", () => {
    expect(parseMarketCsv("quartier;date;prix\nGuéliz;2027-03-01;100")).toEqual({ ok: false, code: "HEADER", missing: ["chambres", "occupe"] });
    expect(parseMarketCsv("quartier;chambres;date;prix;occupe\n")).toEqual({ ok: false, code: "EMPTY" });
  });
});

describe("providers: none by default, no scraping", () => {
  it("the HTTP provider stays off unless configured with an https URL", async () => {
    expect(marketProviderFromEnv({}).enabled).toBe(false);
    expect(marketProviderFromEnv({ MARKET_PROVIDER: "http", MARKET_HTTP_URL: "http://insecure.example" }).enabled).toBe(false);
    await expect(new DisabledMarketProvider().fetch()).rejects.toThrow(/fournisseur/);
    const p = marketProviderFromEnv({ MARKET_PROVIDER: "http", MARKET_HTTP_URL: "https://data.example/api", MARKET_HTTP_NAME: "Source" });
    expect(p).toMatchObject({ enabled: true, name: "http:Source" });
  });

  it("the HTTP provider keeps only valid observations", async () => {
    const calls: string[] = [];
    const fake = (async (u: URL) => {
      calls.push(String(u));
      return new Response(JSON.stringify([{ ref: "x", neighbourhood: "gueliz", bedrooms: 2, date: "2027-03-01", priceCents: 90_000, occupied: true }, { ref: "y", neighbourhood: "Guéliz!", bedrooms: 2, date: "2027-03-01", priceCents: 1, occupied: true }]));
    }) as unknown as typeof fetch;
    const rows = await new HttpMarketProvider("https://data.example/api", "k", "S", fake).fetch({ neighbourhoods: ["gueliz", "medina"], from: "2027-03-01", to: "2027-03-31" });
    expect(rows).toHaveLength(1);
    expect(calls[0]).toBe("https://data.example/api?neighbourhood=gueliz%2Cmedina&from=2027-03-01&to=2027-03-31");
    expect(checkObservation({ ref: "", neighbourhood: "a", bedrooms: 1, date: "2027-01-01", priceCents: 100, occupied: false })).toBeNull();
  });
});

describe("the market signal in the suggestions", () => {
  const params: RevenueParams = { ...DEFAULT_REVENUE_PARAMS, lastMinuteDays: 0, farFutureDays: 0, gapMaxNights: 0 };
  const ctx = (market: NightContext["market"]): NightContext => ({ night: "2027-03-10", referenceCents: 100_000, leadDays: 30, occupancyBps: null, gapLength: null, minNights: 1, events: [], market });
  const stats = { samples: 5, medianCents: 140_000, occupancyBps: 8_000 };

  it("off with weight 0 or too few comparables; validated bounds", () => {
    expect(marketSignal(stats, { weightBps: 0, minSamples: 3, windowDays: 3 })).toBeNull();
    expect(marketSignal({ ...stats, samples: 2 }, { weightBps: 5_000, minSamples: 3, windowDays: 3 })).toBeNull();
    expect(marketSignal(stats, { weightBps: 5_000, minSamples: 3, windowDays: 3 })).toEqual({ ...stats, weightBps: 5_000 });
    expect(marketSignalErrors({ weightBps: 10_001, minSamples: 0, windowDays: 31 })).toEqual(["weightBps", "minSamples", "windowDays"]);
  });

  it("pull = (median − price) × weight, rounded half up", () => {
    expect(marketPull(100_000, { ...stats, weightBps: 5_000 })).toBe(20_000);
    expect(marketPull(100_000, { ...stats, medianCents: 60_000, weightBps: 2_500 })).toBe(-10_000);
    expect(marketPull(100_001, { ...stats, medianCents: 100_000, weightBps: 5_000 })).toBe(0); // −0,5 → 0
  });

  it("moves the price toward the median, rounded to the dirham, with a MARKET reason", () => {
    const s = suggestNight(ctx({ ...stats, weightBps: 5_000 }), params, { floorCents: 50_000, ceilingCents: 300_000 });
    expect(s.suggestedCents).toBe(120_000);
    expect(s.reasons.map((r) => r.code)).toEqual(["MARKET"]);
    expect(s.reasons[0]).toMatchObject({ cents: 20_000 });
    expect(s.reasons[0].label).toMatch(/médiane 1 400 MAD \(5 comparables, remplissage 80 %\), poids 50 %/);
    // 33,33 %: 100 000 + 13 332,… → 113 332 → 113 300 (whole dirham, half up).
    expect(suggestNight(ctx({ ...stats, weightBps: 3_333 }), params, { floorCents: 50_000, ceilingCents: 300_000 }).suggestedCents).toBe(113_300);
  });

  it("stays within floor and ceiling: the ceiling stops a pull up, the floor a pull down", () => {
    const up = suggestNight(ctx({ ...stats, weightBps: 10_000 }), params, { floorCents: 50_000, ceilingCents: 110_000 });
    expect(up.suggestedCents).toBe(110_000);
    expect(up.reasons.map((r) => r.code)).toEqual(["MARKET", "CEILING"]);
    const down = suggestNight(ctx({ ...stats, medianCents: 40_000, weightBps: 10_000 }), params, { floorCents: 80_000, ceilingCents: 300_000 });
    expect(down.suggestedCents).toBe(80_000);
    expect(down.reasons.map((r) => r.code)).toEqual(["MARKET", "FLOOR"]);
  });

  it("comes after the other adjustments, on their result", () => {
    const withLow = suggestNight({ ...ctx({ ...stats, weightBps: 5_000 }), occupancyBps: 1_000 }, params, { floorCents: 50_000, ceilingCents: 300_000 });
    // −10 % low occupancy → 90 000, then half way to 140 000 → 115 000.
    expect(withLow.suggestedCents).toBe(115_000);
    expect(withLow.reasons.map((r) => r.code)).toEqual(["LOW_OCCUPANCY", "MARKET"]);
    // No signal: unchanged behaviour.
    expect(suggestNight(ctx(null), params, { floorCents: 50_000, ceilingCents: 300_000 })).toMatchObject({ suggestedCents: 100_000, reasons: [] });
  });
});
