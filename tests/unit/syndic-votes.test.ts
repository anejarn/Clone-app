import { describe, expect, it } from "vitest";
import { bpsText, proxiesHeld, proxyHolderKey, proxyLimitReached, tally, type ProxyHolding, type TallyInput, type VoteInput } from "@/lib/syndic/votes";

/** V2-5: tallies of an assemblée générale's resolutions, weighted by tantièmes (lib/syndic/votes.ts). */

const v = (lotId: string, choice: VoteInput["choice"], weight: number, ownerId = lotId): VoteInput => ({ lotId, ownerId, choice, weight });
const base = (votes: VoteInput[], over: Partial<TallyInput> = {}): TallyInput => ({ majority: "SIMPLE", quorumBps: 0, totalWeight: 1000, totalOwners: 10, votes, ...over });

describe("weights", () => {
  it("adds tantièmes per choice and counts lots", () => {
    const r = tally(base([v("A", "FOR", 300), v("B", "AGAINST", 200), v("C", "ABSTAIN", 100)]));
    expect(r).toMatchObject({ forWeight: 300, againstWeight: 200, abstainWeight: 100, votedWeight: 600, lotsVoted: 3, forOwners: 1 });
  });

  it("refuses a lot voting twice, a zero weight, more tantièmes than the key", () => {
    expect(() => tally(base([v("A", "FOR", 1), v("A", "AGAINST", 1)]))).toThrow(/once/);
    expect(() => tally(base([v("A", "FOR", 0)]))).toThrow(RangeError);
    expect(() => tally(base([v("A", "FOR", 600), v("B", "FOR", 401)]))).toThrow(/more tantièmes/);
    expect(() => tally(base([], { totalWeight: 0 }))).toThrow(RangeError);
    expect(() => tally(base([], { quorumBps: 10_001 }))).toThrow(RangeError);
  });
});

describe("quorum", () => {
  it("reached when the lots that voted (abstentions included) hold at least the quorum", () => {
    expect(tally(base([v("A", "ABSTAIN", 500)], { quorumBps: 5000 })).quorumReached).toBe(true);
    const r = tally(base([v("A", "FOR", 499)], { quorumBps: 5000 }));
    expect(r).toMatchObject({ quorumReached: false, adopted: false, reason: "NO_QUORUM" });
  });

  it("zero quorum: always reached, even with no vote", () => {
    expect(tally(base([], { quorumBps: 0 })).quorumReached).toBe(true);
  });
});

describe("majorities", () => {
  it("SIMPLE: more for than against among votes cast, abstentions ignored, a tie is rejected", () => {
    expect(tally(base([v("A", "FOR", 101), v("B", "AGAINST", 100), v("C", "ABSTAIN", 700)])).adopted).toBe(true);
    expect(tally(base([v("A", "FOR", 100), v("B", "AGAINST", 100)]))).toMatchObject({ adopted: false, reason: "MAJORITY_NOT_REACHED" });
    expect(tally(base([v("A", "ABSTAIN", 100)])).adopted).toBe(false);
  });

  it("ABSOLUTE: for strictly more than the threshold of all tantièmes", () => {
    const abs = (forW: number) => tally(base([v("A", "FOR", forW)], { majority: "ABSOLUTE", thresholdBps: 5000 }));
    expect(abs(500).adopted).toBe(false);
    expect(abs(501).adopted).toBe(true);
    expect(abs(501).thresholdBps).toBe(5000);
    expect(() => tally(base([], { majority: "ABSOLUTE" }))).toThrow(/threshold/);
  });

  it("QUALIFIED: for at least the threshold (e.g. two thirds) of all tantièmes, with exact integer comparison", () => {
    const q = (forW: number, total = 1000) => tally(base([v("A", "FOR", forW)], { majority: "QUALIFIED", thresholdBps: 6667, totalWeight: total }));
    expect(q(666).adopted).toBe(false);
    expect(q(667).adopted).toBe(true);
    // 10 000 tantièmes: 6 667 needed (6 666 × 10 000 < 6 667 × 10 000).
    expect(q(6666, 10_000).adopted).toBe(false);
    expect(q(6667, 10_000).adopted).toBe(true);
  });

  it("DOUBLE: tantièmes threshold AND headcount of copropriétaires", () => {
    const votes = [v("A", "FOR", 400, "o1"), v("B", "FOR", 300, "o1"), v("C", "AGAINST", 300, "o2")];
    // 700/1000 ≥ 66,67 % but 1 owner for out of 4 < 50 %.
    expect(tally(base(votes, { majority: "DOUBLE", thresholdBps: 6667, headcountBps: 5000, totalOwners: 4 }))).toMatchObject({ adopted: false, reason: "HEADCOUNT_NOT_REACHED", forOwners: 1 });
    // Same with 2 owners in all: 1/2 ≥ 50 %.
    expect(tally(base(votes, { majority: "DOUBLE", thresholdBps: 6667, headcountBps: 5000, totalOwners: 2 })).adopted).toBe(true);
    // Tantièmes not reached.
    expect(tally(base(votes, { majority: "DOUBLE", thresholdBps: 7500, headcountBps: 5000, totalOwners: 2 })).reason).toBe("MAJORITY_NOT_REACHED");
    expect(() => tally(base(votes, { majority: "DOUBLE", thresholdBps: 5000 }))).toThrow(/headcount/);
    expect(() => tally(base(votes, { majority: "DOUBLE", thresholdBps: 5000, headcountBps: 5000, totalOwners: 0 }))).toThrow(RangeError);
  });

  it("DOUBLE: an owner with lots voting both ways counts for when their tantièmes for exceed those against", () => {
    const r = tally(base([v("A", "FOR", 300, "o1"), v("B", "AGAINST", 200, "o1"), v("C", "FOR", 100, "o2"), v("D", "AGAINST", 150, "o2")], { majority: "DOUBLE", thresholdBps: 1, headcountBps: 1, totalOwners: 2 }));
    expect(r.forOwners).toBe(1);
  });

  it("UNANIMITY: every tantième of the key for", () => {
    expect(tally(base([v("A", "FOR", 600), v("B", "FOR", 400)], { majority: "UNANIMITY" })).adopted).toBe(true);
    expect(tally(base([v("A", "FOR", 600), v("B", "ABSTAIN", 400)], { majority: "UNANIMITY" })).adopted).toBe(false);
    expect(tally(base([v("A", "FOR", 600)], { majority: "UNANIMITY" })).adopted).toBe(false);
  });

  it("quorum is checked before the majority", () => {
    expect(tally(base([v("A", "FOR", 300)], { majority: "SIMPLE", quorumBps: 5000 })).reason).toBe("NO_QUORUM");
  });

  it("an unknown majority is refused", () => {
    expect(() => tally(base([], { majority: "PLURALITY" as never }))).toThrow(/unknown/);
  });

  it("percentages in French", () => {
    expect(bpsText(6667)).toBe("66,67 %");
    expect(bpsText(5000)).toBe("50 %");
    expect(bpsText(10_000)).toBe("100 %");
    expect(bpsText(1050)).toBe("10,5 %");
  });
});

describe("proxies (pouvoirs)", () => {
  const px = (lotId: string, choice: VoteInput["choice"], weight: number, giverId: string): VoteInput => ({ lotId, ownerId: giverId, choice, weight, byProxy: true });

  it("a vote under a proxy weighs the lot's tantièmes like any vote, and is counted apart for the PV", () => {
    const r = tally(base([v("A", "FOR", 300), px("B", "FOR", 200, "b"), px("C", "AGAINST", 100, "c")]));
    expect(r).toMatchObject({ forWeight: 500, againstWeight: 100, votedWeight: 600, lotsVoted: 3, proxyLots: 2, proxyWeight: 300, adopted: true });
    expect(tally(base([v("A", "FOR", 300)]))).toMatchObject({ proxyLots: 0, proxyWeight: 0 });
  });

  it("proxies count in the quorum: reached thanks to the lots represented, not reached without them", () => {
    const withProxies = tally(base([v("A", "FOR", 300), px("B", "ABSTAIN", 200, "b")], { quorumBps: 5000 }));
    expect(withProxies).toMatchObject({ votedWeight: 500, quorumReached: true, adopted: true, proxyWeight: 200 });
    expect(tally(base([v("A", "FOR", 300)], { quorumBps: 5000 }))).toMatchObject({ quorumReached: false, reason: "NO_QUORUM" });
  });

  it("the same votes give the same result whether cast by the owner or by a proxy holder", () => {
    const direct = tally(base([v("A", "FOR", 400, "a"), v("B", "AGAINST", 350, "b"), v("C", "FOR", 250, "c")], { majority: "QUALIFIED", thresholdBps: 6500, quorumBps: 5000 }));
    const proxied = tally(base([v("A", "FOR", 400, "a"), px("B", "AGAINST", 350, "b"), px("C", "FOR", 250, "c")], { majority: "QUALIFIED", thresholdBps: 6500, quorumBps: 5000 }));
    expect({ ...proxied, proxyLots: 0, proxyWeight: 0 }).toEqual(direct);
    expect(proxied).toMatchObject({ adopted: true, proxyLots: 2, proxyWeight: 600 });
  });

  it("DOUBLE majority: a proxy vote counts for the copropriétaire who gave it, never for the holder", () => {
    // Holder h votes against for their own lot and for (by proxy) for the lots of b and c.
    const votes = [v("H", "AGAINST", 100, "h"), px("B", "FOR", 400, "b"), px("C", "FOR", 300, "c")];
    const r = tally(base(votes, { majority: "DOUBLE", thresholdBps: 6667, headcountBps: 5000, totalOwners: 4 }));
    expect(r).toMatchObject({ forWeight: 700, forOwners: 2, adopted: true });
    // Had the proxies counted for the holder, a single copropriétaire would be « for »: headcount not reached.
    const wrong = tally(base([v("H", "AGAINST", 100, "h"), v("B", "FOR", 400, "h"), v("C", "FOR", 300, "h")], { majority: "DOUBLE", thresholdBps: 6667, headcountBps: 5000, totalOwners: 4 }));
    expect(wrong).toMatchObject({ forOwners: 1, adopted: false, reason: "HEADCOUNT_NOT_REACHED" });
  });

  it("a lot votes once, by its owner or by its proxy holder, never both", () => {
    expect(() => tally(base([v("A", "FOR", 300), px("A", "AGAINST", 300, "A")]))).toThrow(/once/);
  });

  it("UNANIMITY and ABSOLUTE with every lot represented by proxy", () => {
    const all = [px("A", "FOR", 500, "a"), px("B", "FOR", 500, "b")];
    expect(tally(base(all, { majority: "UNANIMITY", quorumBps: 10_000 }))).toMatchObject({ adopted: true, proxyLots: 2, proxyWeight: 1000 });
    expect(tally(base([px("A", "FOR", 500, "a"), px("B", "AGAINST", 500, "b")], { majority: "ABSOLUTE", thresholdBps: 5000 }))).toMatchObject({ adopted: false, reason: "MAJORITY_NOT_REACHED" });
  });

  const held = (pairs: [string, string][]): ProxyHolding[] => pairs.map(([giverId, holderKey]) => ({ giverId, holderKey }));

  it("holders: a copropriétaire by id, a named person by name (case and spaces ignored)", () => {
    expect(proxyHolderKey({ holderId: "o1", holderName: null })).toBe("o:o1");
    expect(proxyHolderKey({ holderId: null, holderName: "  Maître  Karim BENNANI " })).toBe(proxyHolderKey({ holderName: "maître karim bennani" }));
    expect(proxyHolderKey({ holderName: "Karim" })).not.toBe(proxyHolderKey({ holderId: "Karim" }));
  });

  it("the limit per holder counts the copropriétaires who gave a proxy (several lots of one giver count once)", () => {
    const active = held([["a", "o:h"], ["a", "o:h"], ["b", "o:h"], ["c", "o:x"]]);
    expect(proxiesHeld(active, "o:h")).toBe(2);
    expect(proxiesHeld(active, "o:x")).toBe(1);
    expect(proxiesHeld(active, "o:nobody")).toBe(0);
    // Limit 2: a third giver is refused, another lot of a giver already counted is accepted.
    expect(proxyLimitReached(active, "o:h", "c", 2)).toBe(true);
    expect(proxyLimitReached(active, "o:h", "a", 2)).toBe(false);
    expect(proxyLimitReached(active, "o:h", "c", 3)).toBe(false);
    expect(proxyLimitReached([], "o:h", "a", 1)).toBe(false);
    expect(proxyLimitReached(held([["a", "o:h"]]), "o:h", "b", 1)).toBe(true);
    expect(proxyLimitReached(held([["a", "o:h"]]), "o:other", "b", 1)).toBe(false);
  });

  it("an invalid limit is refused (the parameter is at least 1)", () => {
    expect(() => proxyLimitReached([], "o:h", "a", 0)).toThrow(RangeError);
    expect(() => proxyLimitReached([], "o:h", "a", 1.5)).toThrow(RangeError);
  });
});
