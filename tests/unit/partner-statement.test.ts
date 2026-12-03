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

  // V2 completion: jobs done at residents' (resident_requests given to the partner) are in the statement and the due.
  const jobs: PartnerStatementRow[] = [
    row({ id: "rrjob1", reference: "RS-JOB001", serviceDate: "2026-10-15", startMinutes: 9 * 60, title: "Chaudière en panne", persons: 0, quantity: 1, partnerTotalCents: 45_000, source: "RESIDENT" }),
    row({ id: "rrjob2", reference: "RS-JOB002", serviceDate: "2026-10-31", startMinutes: 9 * 60, title: "Climatisation", persons: 0, quantity: 1, partnerTotalCents: 20_099, partnerPaidAt: "2026-11-03T09:00:00.000Z", source: "RESIDENT" }),
    row({ id: "rrjob3", reference: "RS-JOB003", serviceDate: "2026-11-02", title: "Fuite", persons: 0, quantity: 1, partnerTotalCents: 7_000, source: "RESIDENT" }),
  ];

  it("residents' jobs: in the month's lines (by date and time), total, paid and due, with the conciergerie's services", () => {
    const s = buildPartnerStatement("2026-10", [...rows, ...jobs]);
    expect(s.lines.map((l) => [l.id, l.source])).toEqual([
      ["r2", "CONCIERGE"],
      ["rrjob1", "RESIDENT"],
      ["r4", "CONCIERGE"],
      ["rrjob2", "RESIDENT"],
      ["r1", "CONCIERGE"],
    ]);
    expect(s.count).toBe(5);
    expect(s.totalCents).toBe(99_051 + 45_000 + 20_099);
    expect(s.paidCents).toBe(33_050 + 20_099);
    expect(s.dueCents).toBe(66_001 + 45_000);
    expect(s.totalCents).toBe(s.paidCents + s.dueCents);
    // Only residents' jobs: the same arithmetic.
    expect(buildPartnerStatement("2026-10", jobs)).toMatchObject({ count: 2, totalCents: 65_099, paidCents: 20_099, dueCents: 45_000 });
  });

  it("residents' jobs: in every month's summary and in the amounts still due", () => {
    expect(summarizeByMonth([...rows, ...jobs])).toEqual([
      { month: "2026-11", count: 2, totalCents: 19_345, paidCents: 0, dueCents: 19_345 },
      { month: "2026-10", count: 5, totalCents: 164_150, paidCents: 53_149, dueCents: 111_001 },
      { month: "2026-09", count: 1, totalCents: 99_999, paidCents: 99_999, dueCents: 0 },
    ]);
    expect(totalDue([...rows, ...jobs])).toBe(12_345 + 66_001 + 45_000 + 7_000);
    expect(totalDue(jobs)).toBe(52_000);
  });

  it("a service listed twice is refused (a job is never counted twice)", () => {
    expect(() => buildPartnerStatement("2026-10", [...jobs, jobs[0]])).toThrow(/twice/);
  });

  it("the PDF names a resident's job, and is drawn in the partner's language (Arabic falls back to French)", async () => {
    const input = { organization: { name: "Atlas Conciergerie" }, partnerName: "Plomberie Atlas", statement: buildPartnerStatement("2026-10", [...rows, ...jobs]) };
    const at = new Date("2026-11-02T10:00:00Z");
    const fr = pdfText(await renderPartnerStatementPdf(input, at));
    expect(fr).toContain("Chaudière en panne (intervention chez un résident)");
    expect(fr).toContain("Relevé des prestations - octobre 2026");
    expect(fr).toContain("1 641,50 MAD");
    expect(fr).toContain("1 110,01 MAD");
    expect(fr).not.toContain("Sigma");
    const en = pdfText(await renderPartnerStatementPdf(input, at, "en"));
    expect(en).toContain("Statement of services - October 2026");
    expect(en).toContain("Partner: Plomberie Atlas");
    expect(en).toContain("Still due");
    expect(en).toContain("1 110,01 MAD");
    const es = pdfText(await renderPartnerStatementPdf(input, at, "es"));
    expect(es).toContain("Extracto de servicios - octubre de 2026");
    expect(es).toContain("Pendiente");
    const ar = pdfText(await renderPartnerStatementPdf(input, at, "ar"));
    expect(ar).not.toMatch(/Relevé|Partenaire/);
    expect(ar).toContain(input.partnerName);
  });
});
