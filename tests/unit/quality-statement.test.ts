import { describe, expect, it } from "vitest";
import { assembleStatement, type StatementInput } from "@/lib/finance/statement";
import { renderStatementPdf } from "@/lib/finance/statement-pdf";
import { renderCertificatePdf } from "@/lib/quality/certificate-pdf";
import { evaluateCompliance } from "@/lib/quality/compliance";
import { pdfTexts } from "../support/pdf-text";

/**
 * Lot 11 on the owner statements: a home « au nom du propriétaire » (the owner collected the stays, Sigma's commission
 * and cleaning are then owed by the owner), the mandate type, and a non-resident owner's transfer section (Office des
 * changes, format to validate with the bank). The net due stays the journal's.
 */

const branding = { name: "Sigma", legalName: "Sigma SARL", legalAddress: "Guéliz, Marrakech", ice: "", rcNumber: "", taxIdNumber: "", hasLogo: false, eurRateMicros: null };
// One stay: gross 3 300, cleaning (Sigma) 300, commission 20 % of 3 000 = 600, owner share 2 400.
const entries: StatementInput["entries"] = [
  { kind: "BOOKING", account: "CLEANING_SIGMA", period: "2026-10", originPeriod: null, amountCents: 30_000, listingId: "h1", bookingId: "b1", expenseId: null, description: "Séjour" },
  { kind: "BOOKING", account: "COMMISSION", period: "2026-10", originPeriod: null, amountCents: 60_000, listingId: "h1", bookingId: "b1", expenseId: null, description: "Séjour" },
  { kind: "BOOKING", account: "OWNER_SHARE", period: "2026-10", originPeriod: null, amountCents: 240_000, listingId: "h1", bookingId: "b1", expenseId: null, description: "Séjour" },
];
const input = (over: Partial<StatementInput> = {}): StatementInput => ({
  branding,
  owner: { id: "o1", name: "Claire Martin" },
  month: "2026-10",
  provisional: false,
  listings: [{ id: "h1", title: "Riad Zitoun", managementType: "MANAGED", mandateType: "FULL_MANAGEMENT" }],
  entries,
  bookings: [{ id: "b1", checkIn: "2026-10-05", checkOut: "2026-10-08", source: "DIRECT", nights: 3, monthNights: { "2026-10": 3 } }],
  expenses: [],
  previousNetDueCents: 0,
  previousPayoutsCents: 0,
  payouts: [],
  projectedRents: [],
  ...over,
});

describe("statements and mandates (Lot 11)", () => {
  it("a full-management home: unchanged figures, no collection line", () => {
    const d = assembleStatement(input());
    expect(d.summary.netDueCents).toBe(240_000);
    expect(d.summary.balanceCents).toBe(240_000);
    expect(d.summary.collectedByOwnerCents).toBeUndefined();
    expect(d.listings[0]).toMatchObject({ mandateType: "FULL_MANAGEMENT" });
    expect(d.listings[0].ownerCollects).toBeUndefined();
    expect(d.transfer).toBeUndefined();
  });

  it("« au nom du propriétaire »: what the owner collected is deducted, the balance is Sigma's commission and cleaning", () => {
    const d = assembleStatement(input({ listings: [{ id: "h1", title: "Riad Zitoun", managementType: "MANAGED", mandateType: "FULL_MANAGEMENT", ownerCollects: true }] }));
    expect(d.summary.netDueCents).toBe(240_000);
    expect(d.listings[0].collectedCents).toBe(330_000);
    expect(d.summary.collectedByOwnerCents).toBe(330_000);
    expect(d.summary.balanceCents).toBe(-90_000);
    // Earlier months' collections carry over.
    const next = assembleStatement(input({ entries: [], bookings: [], month: "2026-11", previousNetDueCents: 240_000, previousCollectedCents: 330_000, listings: [{ id: "h1", title: "Riad Zitoun", managementType: "MANAGED", ownerCollects: true }] }));
    expect(next.summary.previousBalanceCents).toBe(-90_000);
    expect(next.summary.balanceCents).toBe(-90_000);
  });

  it("a non-resident owner's statement carries the transfer section and certification line", async () => {
    const transfer = { residency: "NON_RESIDENT" as const, residenceCountry: "FR", accountHolder: "Claire Martin", bankName: "Banque Populaire", accountLast4: "4321", swiftBic: "BCPOMAMC" };
    const d = assembleStatement(input({ transfer }));
    expect(d.transfer).toEqual(transfer);
    expect(assembleStatement(input({ transfer: { ...transfer, residency: "RESIDENT" } })).transfer).toBeUndefined();
    const text = pdfTexts(await renderStatementPdf(d, { version: 1, generatedAt: new Date("2026-11-03T10:00:00Z") })).join(" ");
    expect(text).toContain("Office des changes");
    expect(text).toContain("Format à valider avec la banque.");
    expect(text).toContain("se terminant par 4321");
    expect(text).toContain("certifie");
    expect(text).toContain("Mandat de gestion complète");
    expect(text).not.toContain("1234");
  });

  it("the compliance certificate PDF lists the four checks and the verdict", async () => {
    const result = evaluateCompliance({ today: "2026-11-28", license: { number: "A-1", expiresOn: "2027-06-30" }, stays: [], taxes: [], insurances: [] });
    const text = pdfTexts(await renderCertificatePdf({ branding, owner: { name: "Claire Martin" }, listing: { title: "Riad Zitoun", address: "Derb 1", city: "Marrakech" }, today: "2026-11-28", result, reference: "CERT-1" }, new Date("2026-11-28T10:00:00Z"))).join(" ");
    expect(text).toContain("Certificat de conformité du logement");
    expect(text).toContain("Non conforme");
    expect(text).toContain("Assurance");
    expect(text).toContain("28/11/2026");
  });
});
