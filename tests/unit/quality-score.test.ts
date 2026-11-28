import { describe, expect, it } from "vitest";
import { cleaningOnTime, computeQualityScore, shouldAlert, type QualityInput } from "@/lib/quality/score";
import { evaluateCompliance, type ComplianceInput } from "@/lib/quality/compliance";
import { drawSpotCheck, inspectionBlockers, inspectionScore, maintenanceDue, needsRestock, nextMaintenanceDate, skippedMaintenanceDate } from "@/lib/quality/operations";

/** Lot 11, pure rules: the quality score and its alert, the compliance certificate, stocks, maintenance, inspections. */

const empty: QualityInput = { ratings: [], tickets: [], cleanings: [], inspectedRooms: 0, conformRooms: 0, hadStays: false };

describe("quality score", () => {
  it("weights reviews 40, problems 25, cleaning 20, inspections 15", () => {
    const r = computeQualityScore({ ratings: [5, 4], tickets: [{ priority: "NORMAL" }], cleanings: [{ onTime: true }, { onTime: true }, { onTime: true }, { onTime: false }], inspectedRooms: 4, conformRooms: 3, hadStays: true });
    expect(r.components).toMatchObject({ reviews: 87.5, problems: 85, cleaning: 75, inspections: 75 });
    // (40×87.5 + 25×85 + 20×75 + 15×75) / 100 = 82.75
    expect(r.score).toBe(83);
    expect(r.components.counts).toEqual({ reviews: 2, tickets: 1, cleanings: 4, lateCleanings: 1, inspectedRooms: 4 });
  });

  it("leaves out the components without data, and has no score without any", () => {
    expect(computeQualityScore(empty).score).toBeNull();
    expect(computeQualityScore({ ...empty, ratings: [3] }).score).toBe(50);
    // A home with stays and no problem: problems 100 counts.
    expect(computeQualityScore({ ...empty, ratings: [3], hadStays: true }).score).toBe(Math.round((40 * 50 + 25 * 100) / 65));
  });

  it("an urgent or high report counts double, the problems sub-score never goes below 0", () => {
    expect(computeQualityScore({ ...empty, tickets: [{ priority: "URGENT" }, { priority: "HIGH" }] }).components.problems).toBe(40);
    expect(computeQualityScore({ ...empty, tickets: Array.from({ length: 9 }, () => ({ priority: "LOW" as const })) }).components.problems).toBe(0);
    expect(() => computeQualityScore({ ...empty, inspectedRooms: 1, conformRooms: 2 })).toThrow(RangeError);
  });

  it("alerts below the threshold once, and on a drop", () => {
    const rule = { below: 70, dropPoints: 10 };
    expect(shouldAlert(75, 68, rule)).toBe("BELOW_THRESHOLD");
    expect(shouldAlert(null, 60, rule)).toBe("BELOW_THRESHOLD");
    expect(shouldAlert(65, 62, rule)).toBeNull();
    expect(shouldAlert(95, 85, rule)).toBe("DROP");
    expect(shouldAlert(95, 86, rule)).toBeNull();
    expect(shouldAlert(80, null, rule)).toBeNull();
  });

  it("a cleaning is on time when completed before the end of its window", () => {
    const endsAt = new Date("2026-11-20T15:00:00Z");
    expect(cleaningOnTime({ endsAt, completedAt: new Date("2026-11-20T14:59:00Z") })).toBe(true);
    expect(cleaningOnTime({ endsAt, completedAt: new Date("2026-11-20T15:01:00Z") })).toBe(false);
    expect(cleaningOnTime({ endsAt, completedAt: null })).toBe(false);
  });
});

describe("compliance certificate", () => {
  const ok: ComplianceInput = {
    today: "2026-11-28",
    license: { number: "80-14/2026/123", expiresOn: "2027-06-30" },
    stays: [{ travelers: 2, declared: 2 }],
    taxes: [{ closed: true, amountCents: 5_000 }],
    insurances: [{ validUntil: "2027-03-31" }],
  };

  it("is compliant when the four checks are OK", () => {
    const r = evaluateCompliance(ok);
    expect(r.compliant).toBe(true);
    expect(r.checks.map((c) => [c.key, c.status])).toEqual([["license", "OK"], ["declarations", "OK"], ["taxes", "OK"], ["insurance", "OK"]]);
    expect(r.checks[0].detail).toContain("30/06/2027");
  });

  it("flags each missing point", () => {
    const r = evaluateCompliance({ ...ok, license: { number: "X", expiresOn: "2026-11-27" }, stays: [{ travelers: 2, declared: 1 }, { travelers: 0, declared: 0 }], taxes: [{ closed: false, amountCents: 3_000 }, { closed: false, amountCents: 0 }], insurances: [] });
    expect(r.compliant).toBe(false);
    expect(r.checks.map((c) => c.status)).toEqual(["MISSING", "MISSING", "MISSING", "MISSING"]);
    expect(r.checks[1].detail).toContain("2 séjour(s) sur 2");
    expect(r.checks[2].detail).toContain("1 séjour(s)");
  });

  it("warns before expiry (licence within 60 days, insurance within 30) and without a date", () => {
    const r = evaluateCompliance({ ...ok, license: { number: "X", expiresOn: "2027-01-15" }, insurances: [{ validUntil: "2026-12-20" }] });
    expect(r.checks.find((c) => c.key === "license")!.status).toBe("WARNING");
    expect(r.checks.find((c) => c.key === "insurance")!.status).toBe("WARNING");
    expect(evaluateCompliance({ ...ok, insurances: [{ validUntil: null }] }).checks[3].status).toBe("WARNING");
    expect(evaluateCompliance({ ...ok, license: { number: null, expiresOn: null } }).checks[0].status).toBe("MISSING");
    expect(evaluateCompliance({ ...ok, stays: [] }).checks[1].status).toBe("OK");
  });
});

describe("stocks, maintenance, inspections", () => {
  it("restock at or below the minimum", () => {
    expect(needsRestock({ quantity: 2, minQuantity: 2 })).toBe(true);
    expect(needsRestock({ quantity: 3, minQuantity: 2 })).toBe(false);
  });

  it("a plan opens its task lead days before it is due, then moves by its interval", () => {
    const plan = { nextDueOn: "2026-12-10", leadDays: 7, active: true, openTaskId: null };
    expect(maintenanceDue(plan, "2026-12-02")).toBe(false);
    expect(maintenanceDue(plan, "2026-12-03")).toBe(true);
    expect(maintenanceDue({ ...plan, openTaskId: "t1" }, "2026-12-20")).toBe(false);
    expect(maintenanceDue({ ...plan, active: false }, "2026-12-20")).toBe(false);
    expect(nextMaintenanceDate("2026-12-08", 90)).toBe("2027-03-08");
    expect(skippedMaintenanceDate("2026-01-10", 30, "2026-03-01")).toBe("2026-03-11");
    expect(() => nextMaintenanceDate("2026-12-08", 0)).toThrow(RangeError);
  });

  it("an inspection finishes with a photo and a verdict per room; its score is the share conform", () => {
    expect(inspectionBlockers([{ roomName: "Salon", hasPhoto: true, conforms: true }, { roomName: "Cuisine", hasPhoto: false, conforms: true }, { roomName: "Chambre", hasPhoto: true, conforms: null }])).toEqual(["Cuisine", "Chambre"]);
    expect(inspectionScore([{ conforms: true }, { conforms: false }, { conforms: true }])).toBe(67);
    expect(inspectionScore([])).toBeNull();
  });

  it("the spot-check draws among homes never inspected first, else the least recently inspected half", () => {
    const c = [
      { listingId: "a", lastInspectedAt: "2026-11-20" },
      { listingId: "b", lastInspectedAt: null },
      { listingId: "c", lastInspectedAt: "2026-10-01" },
    ];
    expect(drawSpotCheck(c, 0.99)!.listingId).toBe("b");
    const seen = new Set([0, 0.3, 0.6, 0.99].map((r) => drawSpotCheck(c.filter((x) => x.lastInspectedAt), r)!.listingId));
    expect(seen).toEqual(new Set(["c"]));
    expect(drawSpotCheck([], 0.5)).toBeNull();
  });
});
