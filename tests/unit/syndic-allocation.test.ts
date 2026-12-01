import { describe, expect, it } from "vitest";
import {
  allocateByOwners,
  allocateByTantiemes,
  annualWorksFund,
  checkKey,
  checkOwnerShares,
  computeCall,
  computeRegularisation,
  periodShare,
  provisionalAmounts,
  splitOverPeriods,
  type LotTantiemes,
  type OwnerShare,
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
