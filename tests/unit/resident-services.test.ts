import { describe, expect, it } from "vitest";
import { sigmaEffect, ownerEffect } from "@/lib/finance/ledger";
import { coownerMessages } from "@/lib/i18n/coowner";
import { staffMessages, STAFF_LOCALES } from "@/lib/i18n/staff";
import { checklistText, DEFAULT_RESIDENT_CHECKLISTS, parseChecklist, pickText, RESIDENT_KINDS } from "@/lib/resident/offers";
import { addDaysIso, nextVisitDay, visitIntervalDays } from "@/lib/resident/plan";
import { catalogueTotals, parseQuoteRows, quoteTotals, quoteValid, readQuoteLines } from "@/lib/resident/quote";
import { renderResidentReportPdf } from "@/lib/resident/report-pdf";
import { minutesUntil, parseSlots, readSlots, residentMayCancel, respectsLead, slotsText, slotText } from "@/lib/resident/slots";
import { canMove, residentReference } from "@/lib/resident/status";

/** V2-6, services aux résidents: devis totals and margin (MAD centimes), catalogue prices, slots, plans, statuses. */

describe("devis totals and margin", () => {
  it("sums every line exactly, cost and margin in integer centimes", () => {
    const r = quoteTotals([
      { label: "Déplacement", quantity: 1, unitCents: 15_000, costUnitCents: 10_000 },
      { label: "Pièce", quantity: 1, unitCents: 42_050, costUnitCents: 30_025 },
      { label: "Main-d'œuvre (heure)", quantity: 3, unitCents: 12_033, costUnitCents: 8_011 },
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.totals.lines.map((l) => [l.totalCents, l.costCents])).toEqual([
      [15_000, 10_000],
      [42_050, 30_025],
      [36_099, 24_033],
    ]);
    expect(r.totals.totalCents).toBe(93_149);
    expect(r.totals.costTotalCents).toBe(64_058);
    expect(r.totals.marginCents).toBe(29_091);
    expect(r.totals.marginCents).toBe(r.totals.totalCents - r.totals.costTotalCents);
    // 29 091 / 93 149 = 31,23 % (rounded half up to the basis point).
    expect(r.totals.marginBps).toBe(3123);
  });

  it("allows one line below cost but never a devis with a negative margin", () => {
    expect(quoteTotals([{ label: "Déplacement offert", quantity: 1, unitCents: 0, costUnitCents: 5_000 }, { label: "Pièce", quantity: 1, unitCents: 30_000, costUnitCents: 20_000 }]).ok).toBe(true);
    expect(quoteTotals([{ label: "Pièce", quantity: 2, unitCents: 10_000, costUnitCents: 10_001 }])).toEqual({ ok: false, problem: "NEGATIVE_MARGIN" });
  });

  it("refuses empty, oversized and malformed devis", () => {
    expect(quoteTotals([])).toEqual({ ok: false, problem: "NO_LINES" });
    expect(quoteTotals(Array.from({ length: 31 }, () => ({ label: "x", quantity: 1, unitCents: 1, costUnitCents: 0 })))).toEqual({ ok: false, problem: "TOO_MANY_LINES" });
    expect(quoteTotals([{ label: " ", quantity: 1, unitCents: 1, costUnitCents: 0 }])).toEqual({ ok: false, problem: "LABEL", line: 0 });
    expect(quoteTotals([{ label: "a", quantity: 1, unitCents: 1, costUnitCents: 0 }, { label: "b", quantity: 0, unitCents: 1, costUnitCents: 0 }])).toEqual({ ok: false, problem: "QUANTITY", line: 1 });
    expect(quoteTotals([{ label: "a", quantity: 1, unitCents: 1.5, costUnitCents: 0 }])).toEqual({ ok: false, problem: "AMOUNT", line: 0 });
    expect(quoteTotals([{ label: "a", quantity: 1, unitCents: -1, costUnitCents: 0 }])).toEqual({ ok: false, problem: "AMOUNT", line: 0 });
    expect(quoteTotals(Array.from({ length: 11 }, () => ({ label: "x", quantity: 50, unitCents: 100_000_000, costUnitCents: 0 })))).toEqual({ ok: false, problem: "TOO_LARGE" });
  });

  it("reads the editor's rows: French amounts, empty rows skipped, half-filled rows refused", () => {
    const r = parseQuoteRows([
      { label: "Diagnostic", quantity: "", unit: "150", cost: "100,50" },
      { label: "", quantity: "", unit: "", cost: "" },
      { label: "Pièce", quantity: "2", unit: "1 250,50", cost: "" },
    ]);
    expect(r).toEqual({ ok: true, lines: [ { label: "Diagnostic", quantity: 1, unitCents: 15_000, costUnitCents: 10_050 }, { label: "Pièce", quantity: 2, unitCents: 125_050, costUnitCents: 0 } ] });
    expect(parseQuoteRows([{ label: "", unit: "10" }])).toEqual({ ok: false, problem: "LABEL", line: 0 });
    expect(parseQuoteRows([{ label: "a", unit: "abc" }])).toEqual({ ok: false, problem: "AMOUNT", line: 0 });
    expect(parseQuoteRows([{ label: "a", quantity: "0", unit: "1" }])).toEqual({ ok: false, problem: "QUANTITY", line: 0 });
  });

  it("stored lines round-trip; a devis is valid through its last day", () => {
    const r = quoteTotals([{ label: "x", quantity: 2, unitCents: 500, costUnitCents: 100 }]);
    if (!r.ok) throw new Error();
    expect(readQuoteLines(JSON.parse(JSON.stringify(r.totals.lines)))).toEqual(r.totals.lines);
    expect(readQuoteLines([{ label: "x" }, "y"])).toEqual([]);
    expect(quoteValid("2027-01-15", "2027-01-15")).toBe(true);
    expect(quoteValid("2027-01-15", "2027-01-16")).toBe(false);
  });
});

describe("catalogue prices (gas bottles, cleaning packages, monitoring visits)", () => {
  it("unit price × quantity, cost the same, margin the difference", () => {
    expect(catalogueTotals(6_000, 4_500, 3)).toEqual({ saleTotalCents: 18_000, costTotalCents: 13_500, marginCents: 4_500 });
    expect(catalogueTotals(25_000, 0, 1)).toEqual({ saleTotalCents: 25_000, costTotalCents: 0, marginCents: 25_000 });
    expect(() => catalogueTotals(1_000, 2_000, 1)).toThrow(RangeError);
    expect(() => catalogueTotals(1_000, 0, 0)).toThrow(RangeError);
    expect(() => catalogueTotals(10.5, 0, 1)).toThrow(RangeError);
  });

  it("a resident's service counts for the organization's result, never for an owner", () => {
    expect(sigmaEffect("SERVICE_MARGIN", 4_500)).toBe(4_500);
    expect(sigmaEffect("SERVICE_PARTNER_COST", 13_500)).toBe(0);
    expect(ownerEffect("SERVICE_MARGIN", 4_500)).toBe(0);
    expect(ownerEffect("SERVICE_PARTNER_COST", 13_500)).toBe(0);
  });
});

describe("slots, notice and cancellation", () => {
  it("reads, formats and parses the organization's slots", () => {
    expect(readSlots([{ start: 840, end: 1080 }, { start: 540, end: 720 }])).toEqual([{ start: 540, end: 720 }, { start: 840, end: 1080 }]);
    expect(readSlots([{ start: 540, end: 720 }, { start: 700, end: 800 }])).toBeNull();
    expect(readSlots([])).toBeNull();
    expect(readSlots([{ start: 600, end: 600 }])).toBeNull();
    expect(slotText({ start: 540, end: 720 })).toBe("09:00–12:00");
    expect(parseSlots("09:00-12:00, 14h00-18:00")).toEqual([{ start: 540, end: 720 }, { start: 840, end: 1080 }]);
    expect(parseSlots("9-12")).toBeNull();
    expect(slotsText([{ start: 540, end: 720 }])).toBe("09:00-12:00");
  });

  it("counts minutes to a local slot in Marrakech (the zone's offset of that day, from the time-zone data)", () => {
    const now = new Date("2026-07-10T08:00:00Z"); // 09:00 in Marrakech (UTC+1 that day)
    expect(minutesUntil("2026-07-10", 10 * 60, now)).toBe(60);
    expect(respectsLead("2026-07-11", 9 * 60, 24, now)).toBe(true);
    expect(respectsLead("2026-07-11", 8 * 60 + 59, 24, now)).toBe(false);
    expect(respectsLead("2026-07-10", 8 * 60, 0, now)).toBe(false);
    expect(residentMayCancel("2026-07-11", 9 * 60, 24, now)).toBe(true);
    expect(residentMayCancel("2026-07-11", 8 * 60, 24, now)).toBe(false);
    expect(residentMayCancel(null, null, 24, now)).toBe(true);
  });
});

describe("remote-monitoring visits", () => {
  it("spaces the visits by the plan's frequency", () => {
    expect([1, 2, 4, 8].map(visitIntervalDays)).toEqual([30, 15, 8, 4]);
    expect(() => visitIntervalDays(0)).toThrow(RangeError);
  });

  it("plans the first visit on the start day, the next one interval days after the last, within a week", () => {
    const p = { startsOn: "2027-02-01", endedOn: null, visitsPerMonth: 2, lastVisitOn: null, openVisit: false };
    expect(nextVisitDay(p, "2027-01-20")).toBeNull();
    expect(nextVisitDay(p, "2027-01-28")).toBe("2027-02-01");
    // The next one is due on 16/02 (15 days later): not yet within a week on 05/02.
    expect(addDaysIso("2027-02-01", 15)).toBe("2027-02-16");
    expect(nextVisitDay({ ...p, lastVisitOn: "2027-02-01" }, "2027-02-05")).toBeNull();
    expect(nextVisitDay({ ...p, lastVisitOn: "2027-02-01" }, "2027-02-10")).toBe("2027-02-16");
    // Overdue: today, not in the past.
    expect(nextVisitDay({ ...p, lastVisitOn: "2027-02-01" }, "2027-03-01")).toBe("2027-03-01");
    expect(nextVisitDay({ ...p, lastVisitOn: "2027-02-01", openVisit: true }, "2027-03-01")).toBeNull();
    expect(nextVisitDay({ ...p, lastVisitOn: "2027-02-01", endedOn: "2027-02-10" }, "2027-02-12")).toBeNull();
  });
});

describe("statuses and catalogue texts", () => {
  it("allows the moves of each kind only", () => {
    expect(canMove("NEW", "QUOTED", "MAINTENANCE")).toBe(true);
    expect(canMove("NEW", "SCHEDULED", "MAINTENANCE")).toBe(false);
    expect(canMove("QUOTED", "ACCEPTED", "MAINTENANCE")).toBe(true);
    expect(canMove("DECLINED", "QUOTED", "MAINTENANCE")).toBe(true);
    expect(canMove("ACCEPTED", "SCHEDULED", "MAINTENANCE")).toBe(true);
    expect(canMove("SCHEDULED", "DONE", "GAS")).toBe(true);
    expect(canMove("NEW", "QUOTED", "GAS")).toBe(false);
    expect(canMove("DONE", "CANCELLED", "CLEANING")).toBe(false);
    expect(canMove("CANCELLED", "SCHEDULED", "CLEANING")).toBe(false);
    expect(residentReference("rr0123456789abcdef0a1b2c")).toBe("RS-0A1B2C");
  });

  it("picks the resident's language, else French; check-lists round-trip", () => {
    expect(pickText({ fr: "Ménage", ar: "تنظيف" }, "ar")).toBe("تنظيف");
    expect(pickText({ fr: "Ménage", ar: "  " }, "ar")).toBe("Ménage");
    expect(pickText({ fr: "Ménage" }, "es")).toBe("Ménage");
    for (const k of RESIDENT_KINDS) expect(parseChecklist(checklistText(DEFAULT_RESIDENT_CHECKLISTS[k]))).toEqual(DEFAULT_RESIDENT_CHECKLISTS[k]);
    expect(DEFAULT_RESIDENT_CHECKLISTS.MONITORING.some((i) => i.requiresPhoto)).toBe(true);
  });

  it("every portal and staff language names every kind and status, without the organization's name", () => {
    for (const l of ["fr", "ar", "en", "es"] as const) {
      const s = coownerMessages(l).services;
      for (const k of RESIDENT_KINDS) expect(s.kind[k]).toBeTruthy();
      expect(JSON.stringify(s)).not.toMatch(/Sigma/);
    }
    for (const l of STAFF_LOCALES) expect(JSON.stringify(staffMessages(l).resident)).not.toMatch(/Sigma/);
  });
});

describe("the visit report (PDF)", () => {
  it("draws a report with its check-list, observations and amount", async () => {
    const pdf = await renderResidentReportPdf(
      {
        organization: { name: "Org démo", legalName: "", legalAddress: "", ice: "" },
        reference: "RS-ABC123",
        kindLabel: "Rapport de visite",
        title: "Suivi à distance",
        copropriete: { name: "Résidence démo", address: "1 rue démo", city: "Marrakech" },
        lot: "Lot A01 · Bâtiment A",
        residentName: "Résidente démo",
        serviceDate: "2027-01-10",
        window: "09:00–12:00",
        doneAt: new Date("2027-01-10T10:30:00Z"),
        doneBy: "Agent démo",
        checklist: [{ label: "Pas de fuite", checked: true, photos: 1 }, { label: "Courrier relevé", checked: false, photos: 0 }],
        workNote: "Appartement en ordre.\nPlantes arrosées.",
        photos: [{ bytes: new Uint8Array([1, 2, 3]), contentType: "image/webp" }],
        amountCents: 25_000,
      },
      new Date("2027-01-10T12:00:00Z"),
    );
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe("%PDF-");
    expect(pdf.byteLength).toBeGreaterThan(1000);
  });
});
