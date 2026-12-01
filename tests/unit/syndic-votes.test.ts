import { describe, expect, it } from "vitest";
import { bpsText, tally, type TallyInput, type VoteInput } from "@/lib/syndic/votes";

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
