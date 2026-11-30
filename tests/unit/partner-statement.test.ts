import { describe, expect, it } from "vitest";
import { buildPartnerStatement, partnerStatementFileName, summarizeByMonth, totalDue, type PartnerStatementRow } from "@/lib/partner/statement";
import { renderPartnerStatementPdf } from "@/lib/partner/statement-pdf";
import { pdfText } from "../support/pdf-text";

/** A partner's monthly statement (V2-2): the month's services carried out, in centimes of dirham, paid and still due. */

const row = (over: Partial<PartnerStatementRow> & Pick<PartnerStatementRow, "id" | "serviceDate" | "partnerTotalCents">): PartnerStatementRow => ({
  reference: over.id.slice(-6).toUpperCase(),
  startMinutes: 600,
  title: "Hammam traditionnel",
  persons: 2,
  quantity: 2,
  partnerPaidAt: null,
  ...over,
});

const rows: PartnerStatementRow[] = [
  row({ id: "r1", serviceDate: "2026-10-31", startMinutes: 18 * 60, partnerTotalCents: 66_000 }),
  row({ id: "r2", serviceDate: "2026-10-02", partnerTotalCents: 33_050, partnerPaidAt: "2026-10-15T10:00:00.000Z" }),
  row({ id: "r3", serviceDate: "2026-11-01", partnerTotalCents: 12_345 }),
  row({ id: "r4", serviceDate: "2026-10-31", startMinutes: 9 * 60, partnerTotalCents: 1 }),
  row({ id: "r5", serviceDate: "2026-09-30", partnerTotalCents: 99_999, partnerPaidAt: "2026-10-01T08:00:00.000Z" }),
];

describe("partner statement", () => {
  it("keeps the month's services only, sorted by date and time, with exact totals in centimes", () => {
    const s = buildPartnerStatement("2026-10", rows);
    expect(s.lines.map((l) => l.id)).toEqual(["r2", "r4", "r1"]);
    expect(s.count).toBe(3);
    expect(s.totalCents).toBe(66_000 + 33_050 + 1);
    expect(s.paidCents).toBe(33_050);
    expect(s.dueCents).toBe(66_001);
    expect(s.totalCents).toBe(s.paidCents + s.dueCents);
    expect(s.lines.map((l) => l.paid)).toEqual([true, false, false]);
  });

  it("an empty month is all zeros; a month boundary is the local service date", () => {
    expect(buildPartnerStatement("2026-08", rows)).toMatchObject({ count: 0, totalCents: 0, paidCents: 0, dueCents: 0, lines: [] });
    expect(buildPartnerStatement("2026-11", rows)).toMatchObject({ count: 1, totalCents: 12_345, dueCents: 12_345 });
    expect(buildPartnerStatement("2026-09", rows)).toMatchObject({ count: 1, totalCents: 99_999, paidCents: 99_999, dueCents: 0 });
  });

  it("refuses a bad month or amount", () => {
    expect(() => buildPartnerStatement("2026-13", rows)).toThrow(RangeError);
    expect(() => buildPartnerStatement("2026-10", [row({ id: "x", serviceDate: "2026-10-01", partnerTotalCents: -1 })])).toThrow(RangeError);
    expect(() => buildPartnerStatement("2026-10", [row({ id: "x", serviceDate: "2026-10-01", partnerTotalCents: 1.5 })])).toThrow(RangeError);
  });

  it("summarizes every month, latest first, and the total still due", () => {
    expect(summarizeByMonth(rows)).toEqual([
      { month: "2026-11", count: 1, totalCents: 12_345, paidCents: 0, dueCents: 12_345 },
      { month: "2026-10", count: 3, totalCents: 99_051, paidCents: 33_050, dueCents: 66_001 },
      { month: "2026-09", count: 1, totalCents: 99_999, paidCents: 99_999, dueCents: 0 },
    ]);
    expect(totalDue(rows)).toBe(12_345 + 66_001);
    expect(totalDue([])).toBe(0);
  });

  it("names the file without accents or spaces", () => {
    expect(partnerStatementFileName("2026-10", "Hammam des Jardins (démo)")).toBe("releve-partenaire_2026-10_Hammam-des-Jardins-demo.pdf");
    expect(partnerStatementFileName("2026-10", "حمام")).toBe("releve-partenaire_2026-10_partenaire.pdf");
  });

  it("draws a PDF with the total and what is still due", async () => {
    const bytes = await renderPartnerStatementPdf({ organization: { name: "Sigma" }, partnerName: "Hammam des Jardins", statement: buildPartnerStatement("2026-10", rows) }, new Date("2026-11-02T10:00:00Z"));
    expect(Buffer.from(bytes).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    const text = pdfText(bytes);
    expect(text).toContain("Partenaire : Hammam des Jardins");
    expect(text).toContain("990,51 MAD");
    expect(text).toContain("660,01 MAD");
  });
});
