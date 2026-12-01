import { describe, expect, it } from "vitest";
import {
  allocateByOwners,
  allocateByOwnershipDays,
  allocateByTantiemes,
  annualWorksFund,
  checkKey,
  checkOwnerShares,
  computeCall,
  computeRegularisation,
  daysInYear,
  ownersAt,
  ownershipSegments,
  periodShare,
  provisionalAmounts,
  splitOverPeriods,
  type LotTantiemes,
  type OwnerShare,
  type OwnershipPeriod,
  type ProvisionCalled,
} from "@/lib/syndic/allocation";

/** V2-5: sharing a copropriété's charges, exact to the centime at every level (lib/syndic/allocation.ts). */

const sum = (xs: Iterable<number>) => [...xs].reduce((s, x) => s + x, 0);
const lots = (pairs: [string, number][]): LotTantiemes[] => pairs.map(([lotId, tantiemes]) => ({ lotId, tantiemes }));
const sole = (ownerId: string): OwnerShare[] => [{ ownerId, shareBps: 10_000 }];

/** A deterministic pseudo-random sequence (no Math.random in tests). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe("keys of tantièmes", () => {
  it("a key is valid only when its tantièmes add up to the declared total", () => {
    expect(checkKey(1000, [250, 250, 500])).toEqual({ sum: 1000, total: 1000, ok: true, diff: 0 });
    expect(checkKey(1000, [250, 250, 499])).toEqual({ sum: 999, total: 1000, ok: false, diff: -1 });
    expect(checkKey(10_000, [5000, 5001])).toMatchObject({ ok: false, diff: 1 });
    expect(checkKey(1000, [0, 1000, 0])).toMatchObject({ ok: true });
    expect(checkKey(1000, [])).toMatchObject({ ok: false, sum: 0, diff: -1000 });
  });

  it("refuses a negative or fractional tantième and a non-positive total", () => {
    expect(() => checkKey(1000, [-1, 1001])).toThrow(RangeError);
    expect(() => checkKey(1000, [0.5, 999.5])).toThrow(RangeError);
    expect(() => checkKey(0, [])).toThrow(RangeError);
    expect(() => checkKey(1.5, [1])).toThrow(RangeError);
  });

  it("owners' shares of a lot add up to 10 000 basis points, each 1..10 000", () => {
    expect(checkOwnerShares(sole("a"))).toBe(true);
    expect(checkOwnerShares([{ ownerId: "a", shareBps: 5000 }, { ownerId: "b", shareBps: 5000 }])).toBe(true);
    expect(checkOwnerShares([{ ownerId: "a", shareBps: 3333 }, { ownerId: "b", shareBps: 3333 }, { ownerId: "c", shareBps: 3334 }])).toBe(true);
    expect(checkOwnerShares([{ ownerId: "a", shareBps: 5000 }, { ownerId: "b", shareBps: 4999 }])).toBe(false);
    expect(checkOwnerShares([{ ownerId: "a", shareBps: 0 }, { ownerId: "b", shareBps: 10_000 }])).toBe(false);
    expect(checkOwnerShares([])).toBe(false);
  });
});

describe("periods", () => {
  it("an annual amount over the periods: exact, extra centimes to the first periods", () => {
    expect(splitOverPeriods(100_000, 4)).toEqual([25_000, 25_000, 25_000, 25_000]);
    expect(splitOverPeriods(100_003, 4)).toEqual([25_001, 25_001, 25_001, 25_000]);
    expect(splitOverPeriods(10, 3)).toEqual([4, 3, 3]);
    expect(splitOverPeriods(1, 12)).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(splitOverPeriods(0, 4)).toEqual([0, 0, 0, 0]);
    for (const periods of [1, 2, 3, 4, 6, 12]) for (const amount of [1, 7, 99, 123_457, 9_999_999]) expect(sum(splitOverPeriods(amount, periods))).toBe(amount);
  });

  it("one period's share, by its 1-based index; an index out of range is refused", () => {
    expect(periodShare(100_003, 4, 1)).toBe(25_001);
    expect(periodShare(100_003, 4, 4)).toBe(25_000);
    expect(() => periodShare(100, 4, 0)).toThrow(RangeError);
    expect(() => periodShare(100, 4, 5)).toThrow(RangeError);
    expect(() => splitOverPeriods(100, 0)).toThrow(RangeError);
  });

  it("the fonds de travaux: rate × annual budget, rounded to the centime (halves away from zero)", () => {
    expect(annualWorksFund(1_000_000, 500)).toBe(50_000);
    expect(annualWorksFund(10_001, 500)).toBe(500); // 500,05 → 500
    expect(annualWorksFund(10_010, 500)).toBe(501); // 500,5 → 501
    expect(annualWorksFund(123_456, 0)).toBe(0);
    expect(() => annualWorksFund(100, -1)).toThrow(RangeError);
    expect(() => annualWorksFund(100, 10_001)).toThrow(RangeError);
  });
});

describe("sharing by tantièmes (largest remainder)", () => {
  it("shares proportionally when exact", () => {
    const r = allocateByTantiemes(100_000, lots([["A", 250], ["B", 250], ["C", 500]]));
    expect([...r.entries()]).toEqual([["A", 25_000], ["B", 25_000], ["C", 50_000]]);
  });

  it("gives the leftover centimes to the largest remainders, ties to the earliest lot", () => {
    // 100 centimes over 3 equal lots: 33,33… each → one extra centime to the first.
    expect([...allocateByTantiemes(100, lots([["A", 1], ["B", 1], ["C", 1]])).values()]).toEqual([34, 33, 33]);
    // 1000 over 333/333/334: quotas 333, 333, 334 exactly.
    expect([...allocateByTantiemes(1000, lots([["A", 333], ["B", 333], ["C", 334]])).values()]).toEqual([333, 333, 334]);
    // 10 over 1/2/3/4 of 10: 1, 2, 3, 4. 11 over the same: quotas 1,1 2,2 3,3 4,4 → remainders .1 .2 .3 .4 → D gets it.
    expect([...allocateByTantiemes(11, lots([["A", 1], ["B", 2], ["C", 3], ["D", 4]])).values()]).toEqual([1, 2, 3, 5]);
    // 2 centimes over 3 equal lots: the two first.
    expect([...allocateByTantiemes(2, lots([["A", 7], ["B", 7], ["C", 7]])).values()]).toEqual([1, 1, 0]);
  });

  it("gives nothing to a lot with zero tantièmes, and still adds up", () => {
    const r = allocateByTantiemes(100_001, lots([["A", 0], ["B", 600], ["C", 0], ["D", 400]]));
    expect(r.get("A")).toBe(0);
    expect(r.get("C")).toBe(0);
    expect(r.get("B")! + r.get("D")!).toBe(100_001);
    expect(r.get("B")).toBe(60_001); // 60 000,6 → B has the largest remainder
  });

  it("refuses a non-zero amount over only zero tantièmes, accepts zero; refuses a lot listed twice", () => {
    expect(() => allocateByTantiemes(1, lots([["A", 0], ["B", 0]]))).toThrow(RangeError);
    expect([...allocateByTantiemes(0, lots([["A", 0], ["B", 0]])).values()]).toEqual([0, 0]);
    expect(() => allocateByTantiemes(10, lots([["A", 1], ["A", 1]]))).toThrow(RangeError);
  });

  it("keeps the sign of a negative amount (a credit) and adds up exactly", () => {
    const r = allocateByTantiemes(-100, lots([["A", 1], ["B", 1], ["C", 1]]));
    expect([...r.values()]).toEqual([-34, -33, -33]);
  });

  it("adds up exactly on many random keys and amounts", () => {
    const rand = rng(18_00);
    for (let n = 0; n < 500; n++) {
      const count = 1 + Math.floor(rand() * 40);
      const weights: number[] = Array.from({ length: count }, () => (rand() < 0.15 ? 0 : 1 + Math.floor(rand() * 400)));
      if (!weights.some((w) => w > 0)) weights[0] = 1;
      const amount = Math.floor(rand() * 50_000_000) - (rand() < 0.1 ? 25_000_000 : 0);
      const r = allocateByTantiemes(amount, weights.map((w, i) => ({ lotId: `L${i}`, tantiemes: w })));
      expect(sum(r.values())).toBe(amount);
      const total = sum(weights);
      weights.forEach((w, i) => {
        const exact = (amount * w) / total;
        expect(Math.abs(r.get(`L${i}`)! - exact)).toBeLessThan(1); // never more than one centime from the exact quota
        if (w === 0) expect(r.get(`L${i}`)).toBe(0);
      });
    }
  });
});

describe("sharing a lot between its owners", () => {
  it("by their shares, exactly", () => {
    const r = allocateByOwners(10_001, [{ ownerId: "x", shareBps: 5000 }, { ownerId: "y", shareBps: 5000 }]);
    expect([...r.entries()]).toEqual([["x", 5001], ["y", 5000]]);
    const t = allocateByOwners(100, [{ ownerId: "a", shareBps: 3333 }, { ownerId: "b", shareBps: 3333 }, { ownerId: "c", shareBps: 3334 }]);
    expect(sum(t.values())).toBe(100);
    expect(t.get("c")).toBe(34);
  });

  it("refuses shares that don't add up to 10 000", () => {
    expect(() => allocateByOwners(100, [{ ownerId: "a", shareBps: 6000 }])).toThrow(RangeError);
  });
});

describe("a provisional call", () => {
  // Two buildings, A (lots A1..A3, lift) and B (B1, B2, no lift), a parking P without tantièmes in the lift key.
  const GENERAL = "gen";
  const LIFT_A = "liftA";
  const keys = new Map<string, LotTantiemes[]>([
    [GENERAL, lots([["A1", 200], ["A2", 200], ["A3", 250], ["B1", 150], ["B2", 150], ["P", 50]])],
    [LIFT_A, lots([["A1", 300], ["A2", 333], ["A3", 367]])],
  ]);
  const owners = new Map<string, OwnerShare[]>([
    ["A1", sole("o1")],
    ["A2", [{ ownerId: "o2", shareBps: 5000 }, { ownerId: "o3", shareBps: 5000 }]],
    ["A3", sole("o4")],
    ["B1", sole("o1")],
    ["B2", sole("o5")],
    ["P", sole("o4")],
  ]);

  it("budget lines per key → the period's amounts, and the fonds de travaux of the period", () => {
    const lines = [
      { keyId: GENERAL, amountCents: 12_000_000 },
      { keyId: GENERAL, amountCents: 3_600_001 },
      { keyId: LIFT_A, amountCents: 2_400_002 },
    ];
    const q1 = provisionalAmounts(lines, 4, 1, 500);
    expect(q1.byKey.get(GENERAL)).toBe(3_900_001); // 15 600 001 / 4 → first quarter gets the centime
    expect(q1.byKey.get(LIFT_A)).toBe(600_001);
    expect(q1.budgetCents).toBe(4_500_002);
    // Fund: 5 % × 18 000 003 = 900 000,15 → 900 000; / 4 = 225 000.
    expect(q1.worksFundCents).toBe(225_000);
    const year = [1, 2, 3, 4].map((i) => provisionalAmounts(lines, 4, i, 500));
    expect(sum(year.map((q) => q.budgetCents))).toBe(18_000_003);
    expect(sum(year.map((q) => q.worksFundCents))).toBe(900_000);
    expect(() => provisionalAmounts([{ keyId: GENERAL, amountCents: -1 }], 4, 1, 0)).toThrow(RangeError);
  });

  it("items per lot and owner add up exactly to the call; a lot without tantièmes in a key pays nothing of it", () => {
    const r = computeCall({ byKey: new Map([[GENERAL, 3_900_001], [LIFT_A, 600_001]]), worksFund: { cents: 225_000, keyId: GENERAL }, keys, owners });
    expect(r.totalCents).toBe(4_725_002);
    expect(sum(r.items.map((i) => i.amountCents))).toBe(r.totalCents);
    expect(sum(r.items.map((i) => i.budgetCents))).toBe(r.budgetCents);
    expect(sum(r.items.map((i) => i.worksFundCents))).toBe(r.worksFundCents);
    for (const it of r.items) {
      expect(it.amountCents).toBe(it.budgetCents + it.worksFundCents);
      expect(sum(Object.values(it.detail))).toBe(it.budgetCents);
    }
    // Per key, the details add up to the key's amount.
    expect(sum(r.items.map((i) => i.detail[GENERAL] ?? 0))).toBe(3_900_001);
    expect(sum(r.items.map((i) => i.detail[LIFT_A] ?? 0))).toBe(600_001);
    // Building B and the parking pay no lift.
    for (const it of r.items.filter((i) => ["B1", "B2", "P"].includes(i.lotId))) expect(it.detail[LIFT_A]).toBeUndefined();
    // B1: 150/1000 of the general key = 585 000,15 → 585 000; fund 150/1000 of 225 000 = 33 750.
    const b1 = r.items.find((i) => i.lotId === "B1")!;
    expect(b1).toMatchObject({ ownerId: "o1", budgetCents: 585_000, worksFundCents: 33_750, amountCents: 618_750 });
  });

  it("several owners of one lot: one item each, by share, adding up to the lot's amount", () => {
    const r = computeCall({ byKey: new Map([[GENERAL, 3_900_001], [LIFT_A, 600_001]]), worksFund: { cents: 225_000, keyId: GENERAL }, keys, owners });
    const a2 = r.items.filter((i) => i.lotId === "A2");
    expect(a2.map((i) => i.ownerId)).toEqual(["o2", "o3"]);
    // A2's general part: 200/1000 × 3 900 001 = 780 000,2 → 780 000; lift: 333/1000 × 600 001 = 199 800,333 → 199 800.
    expect(sum(a2.map((i) => i.budgetCents))).toBe(780_000 + 199_800);
    expect(Math.abs(a2[0].amountCents - a2[1].amountCents)).toBeLessThanOrEqual(2);
  });

  it("an owner of two lots gets one item per lot", () => {
    const r = computeCall({ byKey: new Map([[GENERAL, 1_000_000]]), keys, owners });
    expect(r.items.filter((i) => i.ownerId === "o1").map((i) => i.lotId)).toEqual(["A1", "B1"]);
    expect(r.items.filter((i) => i.ownerId === "o4").map((i) => i.lotId)).toEqual(["A3", "P"]);
  });

  it("leaves out lots whose share is zero (zero-tantième lots, zero amounts)", () => {
    const r = computeCall({ byKey: new Map([[LIFT_A, 1_000]]), keys, owners });
    expect(r.items.map((i) => i.lotId).sort()).toEqual(["A1", "A2", "A2", "A3"]);
    expect(computeCall({ byKey: new Map([[GENERAL, 0]]), keys, owners }).items).toEqual([]);
  });

  it("an exceptional call by one key (e.g. works on the lift)", () => {
    const r = computeCall({ byKey: new Map([[LIFT_A, 5_000_000]]), keys, owners });
    expect(r).toMatchObject({ totalCents: 5_000_000, budgetCents: 5_000_000, worksFundCents: 0 });
    expect(sum(r.items.map((i) => i.amountCents))).toBe(5_000_000);
  });

  it("refuses an unknown key and a lot that receives an amount without owners (or bad shares)", () => {
    expect(() => computeCall({ byKey: new Map([["nope", 100]]), keys, owners })).toThrow(/unknown key/);
    const noOwner = new Map(owners);
    noOwner.delete("P");
    expect(() => computeCall({ byKey: new Map([[GENERAL, 100_000]]), keys, owners: noOwner })).toThrow(/without owners/);
    const badShares = new Map(owners);
    badShares.set("A2", [{ ownerId: "o2", shareBps: 5000 }, { ownerId: "o3", shareBps: 4000 }]);
    expect(() => computeCall({ byKey: new Map([[GENERAL, 100_000]]), keys, owners: badShares })).toThrow(/10000/);
    // A lot without owners but with no amount (zero tantièmes) is fine.
    const lonely = new Map(keys);
    lonely.set(GENERAL, [...keys.get(GENERAL)!, { lotId: "Z", tantiemes: 0 }]);
    expect(() => computeCall({ byKey: new Map([[GENERAL, 100_000]]), keys: lonely, owners })).not.toThrow();
  });

  it("adds up exactly on many random copropriétés, keys, owners and amounts", () => {
    const rand = rng(10_612);
    for (let n = 0; n < 200; n++) {
      const lotCount = 1 + Math.floor(rand() * 30);
      const ids = Array.from({ length: lotCount }, (_, i) => `L${i}`);
      const keyCount = 1 + Math.floor(rand() * 3);
      const ks = new Map<string, LotTantiemes[]>();
      for (let k = 0; k < keyCount; k++) {
        const w: number[] = ids.map(() => (k > 0 && rand() < 0.4 ? 0 : 1 + Math.floor(rand() * 500)));
        if (!w.some((x) => x > 0)) w[0] = 1;
        ks.set(`K${k}`, ids.map((lotId, i) => ({ lotId, tantiemes: w[i] })));
      }
      const os = new Map<string, OwnerShare[]>();
      for (const id of ids) {
        const c = rand() < 0.2 ? 2 + Math.floor(rand() * 2) : 1;
        const shares = c === 1 ? [10_000] : c === 2 ? [6000, 4000] : [3333, 3333, 3334];
        os.set(id, shares.map((s, i) => ({ ownerId: `O${Math.floor(rand() * lotCount)}-${i}`, shareBps: s })).filter((o, i, all) => all.findIndex((x) => x.ownerId === o.ownerId) === i));
        if (!checkOwnerShares(os.get(id)!)) os.set(id, [{ ownerId: `O${id}`, shareBps: 10_000 }]);
      }
      const byKey = new Map([...ks.keys()].map((k) => [k, Math.floor(rand() * 20_000_000)] as [string, number]));
      const fund = Math.floor(rand() * 1_000_000);
      const r = computeCall({ byKey, worksFund: { cents: fund, keyId: "K0" }, keys: ks, owners: os });
      expect(sum(r.items.map((i) => i.amountCents))).toBe(sum(byKey.values()) + fund);
      for (const [k, v] of byKey) expect(sum(r.items.map((i) => i.detail[k] ?? 0))).toBe(v);
    }
  });
});

describe("year-end regularisation", () => {
  const GENERAL = "gen";
  const keys = new Map([[GENERAL, lots([["A", 600], ["B", 400]])]]);
  const owners = new Map([["A", sole("a")], ["B", sole("b")]]);

  it("actual share − provisions called, per lot and owner; adds up to actual − called", () => {
    const r = computeRegularisation({
      actualByKey: new Map([[GENERAL, 1_100_000]]),
      keys,
      owners,
      called: [
        { lotId: "A", ownerId: "a", detail: { [GENERAL]: 600_000 } },
        { lotId: "B", ownerId: "b", detail: { [GENERAL]: 400_000 } },
      ],
    });
    expect(r.items).toEqual([
      { lotId: "A", ownerId: "a", detail: { [GENERAL]: 60_000 }, amountCents: 60_000 },
      { lotId: "B", ownerId: "b", detail: { [GENERAL]: 40_000 }, amountCents: 40_000 },
    ]);
    expect(r).toMatchObject({ totalCents: 100_000, actualCents: 1_100_000, calledCents: 1_000_000 });
  });

  it("spent less than called: negative items (credits)", () => {
    const r = computeRegularisation({ actualByKey: new Map([[GENERAL, 900_001]]), keys, owners, called: [{ lotId: "A", ownerId: "a", detail: { [GENERAL]: 600_000 } }, { lotId: "B", ownerId: "b", detail: { [GENERAL]: 400_000 } }] });
    expect(r.totalCents).toBe(-99_999);
    expect(sum(r.items.map((i) => i.amountCents))).toBe(-99_999);
    expect(r.items.every((i) => i.amountCents < 0)).toBe(true);
  });

  it("a key with expenses but no provision, a key with provisions but no expense", () => {
    const k2 = new Map([...keys, ["pool", lots([["A", 1], ["B", 0]])]]);
    const r = computeRegularisation({
      actualByKey: new Map([[GENERAL, 1_000_000], ["pool", 0]]),
      keys: k2,
      owners,
      called: [
        { lotId: "A", ownerId: "a", detail: { [GENERAL]: 600_000, pool: 50_000 } },
        { lotId: "B", ownerId: "b", detail: { [GENERAL]: 400_000 } },
      ],
    });
    expect(r.items.find((i) => i.lotId === "A")).toMatchObject({ detail: { pool: -50_000 }, amountCents: -50_000 });
    expect(r.items.find((i) => i.lotId === "B")).toBeUndefined();
    expect(r.totalCents).toBe(-50_000);
  });

  it("a lot sold during the year: the former owner gets their provisions back, the new one bears the actual share", () => {
    const r = computeRegularisation({
      actualByKey: new Map([[GENERAL, 1_000_000]]),
      keys,
      owners: new Map([["A", sole("a2")], ["B", sole("b")]]),
      called: [
        { lotId: "A", ownerId: "a", detail: { [GENERAL]: 300_000 } },
        { lotId: "A", ownerId: "a2", detail: { [GENERAL]: 300_000 } },
        { lotId: "B", ownerId: "b", detail: { [GENERAL]: 400_000 } },
      ],
    });
    expect(r.items.find((i) => i.ownerId === "a")).toMatchObject({ amountCents: -300_000 });
    expect(r.items.find((i) => i.ownerId === "a2")).toMatchObject({ amountCents: 300_000 });
    expect(r.totalCents).toBe(0);
  });
});

describe("sale of a lot during the year: ownership periods and pro rata temporis (rule « à faire valider »)", () => {
  const GENERAL = "gen";
  const period = (start: string | null, end: string | null, owners: OwnerShare[]): OwnershipPeriod => ({ start, end, owners });
  const days = (year: number, periods: OwnershipPeriod[]) => ownershipSegments(year, periods).map((s) => [s.owners.map((o) => o.ownerId).join("+"), s.days]);

  it("days of a year: 365, 366 in a leap year (2028, 2000), not 2100", () => {
    expect(daysInYear(2027)).toBe(365);
    expect(daysInYear(2028)).toBe(366);
    expect(daysInYear(2000)).toBe(366);
    expect(daysInYear(2100)).toBe(365);
    expect(() => daysInYear(1.5)).toThrow(RangeError);
  });

  it("no change: the owner since the origin bears the whole year", () => {
    expect(days(2027, [period(null, null, sole("a"))])).toEqual([["a", 365]]);
    expect(days(2028, [period(null, null, sole("a"))])).toEqual([["a", 366]]);
  });

  it("one sale: the day of the sale is the buyer's first day; the days add up to the year", () => {
    // Sold on 01/07/2027: seller 01/01 → 30/06 (181 days), buyer 01/07 → 31/12 (184 days).
    expect(days(2027, [period(null, "2027-06-30", sole("a")), period("2027-07-01", null, sole("b"))])).toEqual([["a", 181], ["b", 184]]);
    // Leap year: February has 29 days, the seller has one more day.
    expect(days(2028, [period(null, "2028-06-30", sole("a")), period("2028-07-01", null, sole("b"))])).toEqual([["a", 182], ["b", 184]]);
    // Sold on 29/02/2028: the seller has January and 28 days of February.
    expect(days(2028, [period(null, "2028-02-28", sole("a")), period("2028-02-29", null, sole("b"))])).toEqual([["a", 59], ["b", 307]]);
  });

  it("a sale on the first day of the year: the seller has no day of it; on the last day: the buyer has one", () => {
    expect(days(2027, [period(null, "2026-12-31", sole("a")), period("2027-01-01", null, sole("b"))])).toEqual([["b", 365]]);
    expect(days(2027, [period(null, "2027-12-30", sole("a")), period("2027-12-31", null, sole("b"))])).toEqual([["a", 364], ["b", 1]]);
    expect(days(2027, [period(null, "2027-01-01", sole("a")), period("2027-01-02", null, sole("b"))])).toEqual([["a", 1], ["b", 364]]);
  });

  it("several sales in the year, and sales of other years ignored", () => {
    const p = [period(null, "2026-03-31", sole("z")), period("2026-04-01", "2027-03-31", sole("a")), period("2027-04-01", "2027-09-30", sole("b")), period("2027-10-01", null, sole("c"))];
    expect(days(2027, p)).toEqual([["a", 90], ["b", 183], ["c", 92]]);
    expect(days(2026, p)).toEqual([["z", 90], ["a", 275]]);
    expect(days(2025, p)).toEqual([["z", 365]]);
    expect(days(2028, p)).toEqual([["c", 366]]);
    for (const y of [2025, 2026, 2027, 2028]) expect(sum(ownershipSegments(y, p).map((s) => s.days))).toBe(daysInYear(y));
  });

  it("joint owners in a period (indivision) are kept together; periods may be given in any order", () => {
    const joint: OwnerShare[] = [{ ownerId: "b1", shareBps: 6000 }, { ownerId: "b2", shareBps: 4000 }];
    expect(days(2027, [period("2027-07-01", null, joint), period(null, "2027-06-30", sole("a"))])).toEqual([["a", 181], ["b1+b2", 184]]);
  });

  it("days nobody covers go to the next owners (to the previous ones at the end of the year); no period in the year: none", () => {
    expect(days(2027, [period("2027-03-01", null, sole("b"))])).toEqual([["b", 365]]);
    expect(days(2027, [period(null, "2027-01-31", sole("a")), period("2027-03-01", null, sole("b"))])).toEqual([["a", 31], ["b", 334]]);
    expect(days(2027, [period("2027-02-01", "2027-06-30", sole("a"))])).toEqual([["a", 365]]);
    expect(days(2027, [period("2028-01-01", null, sole("b"))])).toEqual([]);
    expect(days(2027, [])).toEqual([]);
  });

  it("refuses overlapping periods, a period ending before it starts, a malformed day", () => {
    expect(() => ownershipSegments(2027, [period(null, "2027-06-30", sole("a")), period("2027-06-30", null, sole("b"))])).toThrow(/overlap/);
    expect(() => ownershipSegments(2027, [period(null, null, sole("a")), period("2027-06-30", null, sole("b"))])).toThrow(/overlap/);
    expect(() => ownershipSegments(2027, [period("2027-07-01", "2027-06-30", sole("a"))])).toThrow(RangeError);
    expect(() => ownershipSegments(2027, [period("2027-02-30", null, sole("a"))])).toThrow(RangeError);
    expect(() => ownershipSegments(2027, [period("01/07/2027", null, sole("a"))])).toThrow(RangeError);
  });

  it("the owners on a given day (a call's issue date): the seller the day before the sale, the buyer on the day", () => {
    const p = [period(null, "2027-06-30", sole("a")), period("2027-07-01", null, sole("b"))];
    expect(ownersAt(p, "2027-06-30")).toEqual(sole("a"));
    expect(ownersAt(p, "2027-07-01")).toEqual(sole("b"));
    expect(ownersAt(p, "2019-01-01")).toEqual(sole("a"));
    expect(ownersAt(p, "2030-12-31")).toEqual(sole("b"));
    expect(ownersAt([period("2027-07-01", null, sole("b"))], "2027-06-30")).toBeNull();
  });

  it("an amount by days: largest remainder, exact to the centime, the earliest period first on ties", () => {
    const segs = ownershipSegments(2027, [period(null, "2027-06-30", sole("a")), period("2027-07-01", null, sole("b"))]);
    // 100 000 × 181 / 365 = 49 589,04… ; × 184 / 365 = 50 410,95… → the centime left goes to the buyer.
    expect([...allocateByOwnershipDays(100_000, segs)]).toEqual([["a", 49_589], ["b", 50_411]]);
    expect([...allocateByOwnershipDays(365, segs)]).toEqual([["a", 181], ["b", 184]]);
    // Two equal halves of a leap year: the extra centime to the first period.
    const halves = ownershipSegments(2028, [period(null, "2028-07-01", sole("a")), period("2028-07-02", null, sole("b"))]);
    expect(halves.map((s) => s.days)).toEqual([183, 183]);
    expect([...allocateByOwnershipDays(101, halves)]).toEqual([["a", 51], ["b", 50]]);
    expect([...allocateByOwnershipDays(0, segs)]).toEqual([["a", 0], ["b", 0]]);
    expect(() => allocateByOwnershipDays(100, [])).toThrow(RangeError);
  });

  it("a credit (negative amount) is shared the same way; an owner of two periods gets the sum", () => {
    const segs = ownershipSegments(2027, [period(null, "2027-03-31", sole("a")), period("2027-04-01", "2027-09-30", sole("b")), period("2027-10-01", null, sole("a"))]);
    const parts = allocateByOwnershipDays(-36_500, segs);
    expect([...parts]).toEqual([["a", -18_200], ["b", -18_300]]);
    expect(sum(parts.values())).toBe(-36_500);
  });

  it("joint buyers share their period by their quotes-parts, after the split by days", () => {
    const joint: OwnerShare[] = [{ ownerId: "b1", shareBps: 6667 }, { ownerId: "b2", shareBps: 3333 }];
    const segs = ownershipSegments(2027, [period(null, "2027-06-30", sole("a")), period("2027-07-01", null, joint)]);
    const parts = allocateByOwnershipDays(100_000, segs);
    expect(parts.get("a")).toBe(49_589);
    expect(parts.get("b1")! + parts.get("b2")!).toBe(50_411);
    expect(parts.get("b1")).toBe(33_609);
    expect(parts.get("b2")).toBe(16_802);
    // Bad shares in a period that bears days are refused.
    expect(() => allocateByOwnershipDays(100, [{ owners: [{ ownerId: "x", shareBps: 9000 }], days: 10 }])).toThrow(RangeError);
  });

  const keys = new Map([[GENERAL, lots([["A", 600], ["B", 400]])]]);

  it("regularisation: the lot's actual share is split by days, each owner gets back the provisions they were called", () => {
    // Year 2027, lot A sold on 01/07: actual 1 000 000 → lot A 600 000 → seller 181/365, buyer 184/365.
    const segments = new Map([["A", ownershipSegments(2027, [period(null, "2027-06-30", sole("a")), period("2027-07-01", null, sole("a2"))])]]);
    const r = computeRegularisation({
      actualByKey: new Map([[GENERAL, 1_000_000]]),
      keys,
      owners: new Map([["A", sole("a2")], ["B", sole("b")]]),
      called: [
        { lotId: "A", ownerId: "a", detail: { [GENERAL]: 300_000 } },
        { lotId: "A", ownerId: "a2", detail: { [GENERAL]: 300_000 } },
        { lotId: "B", ownerId: "b", detail: { [GENERAL]: 400_000 } },
      ],
      segments,
    });
    // 600 000 × 181 / 365 = 297 534,2… → 297 534 ; buyer 302 466.
    expect(r.items).toEqual([
      { lotId: "A", ownerId: "a", detail: { [GENERAL]: -2_466 }, amountCents: -2_466 },
      { lotId: "A", ownerId: "a2", detail: { [GENERAL]: 2_466 }, amountCents: 2_466 },
    ]);
    expect(r).toMatchObject({ totalCents: 0, actualCents: 1_000_000, calledCents: 1_000_000 });
  });

  it("regularisation: without dated periods the behaviour is the previous one (current owners bear the year)", () => {
    const input = { actualByKey: new Map([[GENERAL, 1_100_000]]), keys, owners: new Map([["A", sole("a")], ["B", sole("b")]]), called: [{ lotId: "A", ownerId: "a", detail: { [GENERAL]: 600_000 } }, { lotId: "B", ownerId: "b", detail: { [GENERAL]: 400_000 } }] };
    const before = computeRegularisation(input);
    expect(computeRegularisation({ ...input, segments: new Map() })).toEqual(before);
    expect(computeRegularisation({ ...input, segments: new Map([["A", []]]) })).toEqual(before);
    // One period for the whole year: the same amounts.
    expect(computeRegularisation({ ...input, segments: new Map([["A", ownershipSegments(2027, [period(null, null, sole("a"))])]]) })).toEqual(before);
  });

  it("regularisation: a seller who left before the year bears nothing of it; the current owners are not used for a dated lot", () => {
    // Year 2026 closed in 2027 after lot A was sold on 15/01/2027: the whole of 2026 is the seller's.
    const p = [period(null, "2027-01-14", sole("a")), period("2027-01-15", null, sole("a2"))];
    const r = computeRegularisation({
      actualByKey: new Map([[GENERAL, 1_100_000]]),
      keys,
      owners: new Map([["A", sole("a2")], ["B", sole("b")]]),
      called: [{ lotId: "A", ownerId: "a", detail: { [GENERAL]: 600_000 } }, { lotId: "B", ownerId: "b", detail: { [GENERAL]: 400_000 } }],
      segments: new Map([["A", ownershipSegments(2026, p)]]),
    });
    expect(r.items).toEqual([
      { lotId: "A", ownerId: "a", detail: { [GENERAL]: 60_000 }, amountCents: 60_000 },
      { lotId: "B", ownerId: "b", detail: { [GENERAL]: 40_000 }, amountCents: 40_000 },
    ]);
  });

  it("regularisation: several keys, several sales, joint owners — every key and the total add up exactly", () => {
    const k = new Map([[GENERAL, lots([["A", 333], ["B", 333], ["C", 334]])], ["lift", lots([["A", 1], ["B", 2]])]]);
    const joint: OwnerShare[] = [{ ownerId: "j1", shareBps: 5000 }, { ownerId: "j2", shareBps: 5000 }];
    const segments = new Map([
      ["A", ownershipSegments(2028, [period(null, "2028-02-28", sole("a")), period("2028-02-29", "2028-10-31", joint), period("2028-11-01", null, sole("a3"))])],
      ["B", ownershipSegments(2028, [period(null, "2028-12-30", sole("b")), period("2028-12-31", null, sole("b2"))])],
    ]);
    const called: ProvisionCalled[] = [
      { lotId: "A", ownerId: "a", detail: { [GENERAL]: 83_250, lift: 10_000 } },
      { lotId: "A", ownerId: "j1", detail: { [GENERAL]: 83_250, lift: 10_000 } },
      { lotId: "A", ownerId: "j2", detail: { [GENERAL]: 83_250, lift: 10_000 } },
      { lotId: "B", ownerId: "b", detail: { [GENERAL]: 333_000, lift: 80_000 } },
      { lotId: "C", ownerId: "c", detail: { [GENERAL]: 334_000 } },
    ];
    const r = computeRegularisation({ actualByKey: new Map([[GENERAL, 1_234_567], ["lift", 100_001]]), keys: k, owners: new Map([["A", sole("a3")], ["B", sole("b2")], ["C", sole("c")]]), called, segments });
    const calledTotal = sum(called.flatMap((c) => Object.values(c.detail)));
    expect(r).toMatchObject({ actualCents: 1_334_568, calledCents: calledTotal, totalCents: 1_334_568 - calledTotal });
    expect(sum(r.items.map((i) => i.amountCents))).toBe(r.totalCents);
    for (const key of [GENERAL, "lift"]) {
      const actual = key === GENERAL ? 1_234_567 : 100_001;
      const calledKey = sum(called.map((c) => c.detail[key] ?? 0));
      expect(sum(r.items.map((i) => i.detail[key] ?? 0)), key).toBe(actual - calledKey);
    }
    // The buyer of lot B on 31/12 bears one day of 366 of the lot's share, and was called nothing.
    const b2 = r.items.find((i) => i.ownerId === "b2")!;
    expect(b2.detail[GENERAL]).toBeGreaterThan(0);
    expect(b2.detail[GENERAL]).toBeLessThan(2_000);
    // Lot C has no dated period: its current owner bears its whole share.
    expect(r.items.find((i) => i.ownerId === "c")!.detail[GENERAL]).toBe(r.items.filter((i) => i.lotId === "C").reduce((t, i) => t + (i.detail[GENERAL] ?? 0), 0));
  });

  it("random years, sales and amounts: the items always add up to actual − called, per key", () => {
    const next = rng(20270701);
    for (let n = 0; n < 200; n++) {
      const year = 2024 + Math.floor(next() * 6);
      const total = daysInYear(year);
      const first = Date.parse(`${year}-01-01T00:00:00Z`);
      const cuts = [...new Set(Array.from({ length: Math.floor(next() * 4) }, () => 1 + Math.floor(next() * (total - 1))))].sort((a, b) => a - b);
      const iso = (offset: number) => new Date(first + offset * 86_400_000).toISOString().slice(0, 10);
      const periods: OwnershipPeriod[] = [];
      let start: string | null = null;
      cuts.forEach((c, i) => {
        periods.push(period(start, iso(c - 1), sole(`o${i}`)));
        start = iso(c);
      });
      periods.push(period(start, null, next() < 0.5 ? sole("last") : [{ ownerId: "l1", shareBps: 2500 }, { ownerId: "l2", shareBps: 7500 }]));
      const segs = ownershipSegments(year, periods);
      expect(sum(segs.map((s) => s.days))).toBe(total);
      const actual = Math.floor(next() * 5_000_000);
      const calledA = Math.floor(next() * 3_000_000);
      const r = computeRegularisation({
        actualByKey: new Map([[GENERAL, actual]]),
        keys,
        owners: new Map([["A", sole("last")], ["B", sole("b")]]),
        called: [{ lotId: "A", ownerId: "o0", detail: { [GENERAL]: calledA } }, { lotId: "B", ownerId: "b", detail: { [GENERAL]: 1_000 } }],
        segments: new Map([["A", segs]]),
      });
      expect(r.totalCents).toBe(actual - calledA - 1_000);
      expect(sum(r.items.map((i) => i.amountCents))).toBe(r.totalCents);
      expect(r.items.every((i) => Number.isSafeInteger(i.amountCents))).toBe(true);
    }
  });
});
