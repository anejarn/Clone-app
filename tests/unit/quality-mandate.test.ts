import { describe, expect, it } from "vitest";
import { computeSplit, type SplitInput, type SplitTerms } from "@/lib/finance/split";
import { defaultCommissionBps, mandateTerms, terminationPlan } from "@/lib/quality/mandate";
import { needsOwnerApproval, validationGate } from "@/lib/quality/approval";

/**
 * Lot 11, the two mandate types and their commission (an organization parameter, never a constant), the split they
 * give (commission 20 % / 15 %, cleaning fees to the owner in « gestion à distance »), the termination without fees
 * and the owner's approval threshold.
 */

const org = { defaultCommissionBps: 2000, remoteCommissionBps: 1500 };
const stay: SplitInput = { source: "DIRECT", status: "CONFIRMED", channelBlock: false, checkIn: "2026-11-10", checkOut: "2026-11-13", totalCents: 330_000, cleaningFeeCents: 30_000, platformAmount: null };
const base = { managementType: "MANAGED" as const, commissionBase: "NET_EXCL_CLEANING" as const, allocation: "NIGHTS" as const, platformFeeBps: 0 };

function splitFor(type: "FULL_MANAGEMENT" | "REMOTE_MANAGEMENT", o = org, typed: number | null = null) {
  const t = mandateTerms(type, o, typed);
  const terms: SplitTerms = { ...base, commissionBps: t.commissionBps, cleaningBeneficiary: t.cleaningFeeBeneficiary ?? "SIGMA" };
  return computeSplit(stay, terms);
}

describe("mandate types", () => {
  it("take the organization's default commission of their type", () => {
    expect(defaultCommissionBps("FULL_MANAGEMENT", org)).toBe(2000);
    expect(defaultCommissionBps("REMOTE_MANAGEMENT", org)).toBe(1500);
    expect(defaultCommissionBps("REMOTE_MANAGEMENT", { defaultCommissionBps: 2200, remoteCommissionBps: 1250 })).toBe(1250);
    expect(() => defaultCommissionBps("FULL_MANAGEMENT", { defaultCommissionBps: 12_000, remoteCommissionBps: 0 })).toThrow(RangeError);
  });

  it("full management: 20 % of the rent, Sigma keeps the cleaning", () => {
    const s = splitFor("FULL_MANAGEMENT");
    expect(s.commissionBaseCents).toBe(300_000);
    expect(s.commissionCents).toBe(60_000);
    expect(s.cleaningSigmaCents).toBe(30_000);
    expect(s.ownerShareCents).toBe(240_000);
  });

  it("remote management: 15 % of the rent, the owner organises the cleaning and keeps its fees", () => {
    const s = splitFor("REMOTE_MANAGEMENT");
    expect(s.commissionCents).toBe(45_000);
    expect(s.cleaningSigmaCents).toBe(0);
    expect(s.cleaningOwnerCents).toBe(30_000);
    expect(s.ownerShareCents).toBe(255_000);
    expect(s.ownerTotalCents).toBe(285_000);
  });

  it("a commission typed for the home wins over the default; another organization's parameters apply to its homes", () => {
    expect(splitFor("FULL_MANAGEMENT", org, 1800).commissionCents).toBe(54_000);
    expect(splitFor("REMOTE_MANAGEMENT", { defaultCommissionBps: 2500, remoteCommissionBps: 1000 }).commissionCents).toBe(30_000);
  });
});

describe("termination by the owner", () => {
  it("ends after the notice, without fees; the owner keeps the listing only « à son nom »", () => {
    expect(terminationPlan("2026-11-28", 30, false)).toEqual({ effectiveOn: "2026-12-28", feesCents: 0, ownerKeepsListing: false });
    expect(terminationPlan("2027-01-31", 0, true)).toEqual({ effectiveOn: "2027-01-31", feesCents: 0, ownerKeepsListing: true });
    expect(terminationPlan("2028-02-15", 15, true).effectiveOn).toBe("2028-03-01");
    expect(() => terminationPlan("2026-11-28", -1, false)).toThrow(RangeError);
  });
});

describe("owner approval of expenses", () => {
  it("only an expense rebilled to the owner, strictly above the threshold the owner set", () => {
    expect(needsOwnerApproval({ rebillToOwner: true, amountCents: 100_001 }, 100_000)).toBe(true);
    expect(needsOwnerApproval({ rebillToOwner: true, amountCents: 100_000 }, 100_000)).toBe(false);
    expect(needsOwnerApproval({ rebillToOwner: false, amountCents: 900_000 }, 100_000)).toBe(false);
    expect(needsOwnerApproval({ rebillToOwner: true, amountCents: 900_000 }, null)).toBe(false);
    expect(needsOwnerApproval({ rebillToOwner: true, amountCents: 1 }, 0)).toBe(true);
  });

  it("validation waits for the owner, is refused after a refusal, goes through once approved", () => {
    const e = { rebillToOwner: true, amountCents: 200_000 };
    expect(validationGate({ ...e, approvalStatus: "NOT_REQUIRED" }, 100_000)).toMatchObject({ ok: false, ask: true, code: "APPROVAL_REQUIRED" });
    expect(validationGate({ ...e, approvalStatus: "PENDING" }, 100_000)).toMatchObject({ ok: false, ask: false, code: "APPROVAL_PENDING" });
    expect(validationGate({ ...e, approvalStatus: "REFUSED" }, 100_000)).toMatchObject({ ok: false, code: "APPROVAL_REFUSED" });
    expect(validationGate({ ...e, approvalStatus: "APPROVED" }, 100_000)).toEqual({ ok: true });
    expect(validationGate({ ...e, approvalStatus: "NOT_REQUIRED" }, null)).toEqual({ ok: true });
  });
});
