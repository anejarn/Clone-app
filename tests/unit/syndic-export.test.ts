import { describe, expect, it } from "vitest";
import { callItemLines, COPRO_FR_HEADER, COPRO_MACHINE_HEADER, coproAccountsCsv, coproExportTotals, sortCoproRows, WORKS_FUND_KEY, type CoproExportRow } from "@/lib/syndic/export";

/** V2-5: the copropriété's accounting export (lib/syndic/export.ts), separate from the organization's. */

const row = (over: Partial<CoproExportRow>): CoproExportRow => ({ journal: "CALL", date: "2027-01-01", kind: "PROVISIONAL", label: "Provisions T1 2027", category: "", keyName: "Charges générales", lotNumber: "A1", ownerName: "Mme A", supplier: "", reference: "", amountCents: 0, cancelledOn: "", paidOn: "", id: "x", ...over });

const rows: CoproExportRow[] = [
  row({ journal: "INVOICE", date: "2027-02-10", kind: "INVOICE", label: "Entretien ascenseur", category: "ELEVATOR", keyName: "Ascenseur", lotNumber: "", ownerName: "", supplier: "Otis; Maroc", reference: "F-12", amountCents: 240_000, paidOn: "2027-02-20", id: "i1" }),
  row({ journal: "PAYMENT", date: "2027-01-15", kind: "TRANSFER", label: "", keyName: "", lotNumber: "", ownerName: "Mme A", reference: "VIR 1", amountCents: 150_000, id: "p1" }),
  row({ journal: "PAYMENT", date: "2027-01-16", kind: "CHEQUE", label: "=SUM(A1)", keyName: "", lotNumber: "", ownerName: "M. B", reference: "CHQ 7", amountCents: 99_999, cancelledOn: "2027-01-18", id: "p2" }),
  row({ amountCents: 120_050, id: "c1:gen" }),
  row({ keyName: WORKS_FUND_KEY, amountCents: 6_003, id: "c1:fund" }),
  row({ lotNumber: "A10", ownerName: "M. B", amountCents: 80_000, id: "c2:gen" }),
  row({ lotNumber: "A2", ownerName: "M. B", amountCents: 79_950, id: "c3:gen" }),
  row({ date: "2028-02-01", kind: "REGULARISATION", label: "Régularisation 2027", lotNumber: "A2", ownerName: "M. B", amountCents: -1_234, id: "c4:gen" }),
  row({ journal: "INVOICE", date: "2027-03-01", kind: "INVOICE", label: "Jardinier", category: "GARDEN", keyName: "Charges générales", lotNumber: "", ownerName: "", supplier: "Vert SARL", reference: "", amountCents: 60_000, id: "i2" }),
];

describe("the copropriété's accounting export", () => {
  it("orders the journals (calls, payments, invoices), then dates, lots in natural order", () => {
    expect(sortCoproRows(rows).map((r) => r.id)).toEqual(["c1:gen", "c1:fund", "c3:gen", "c2:gen", "c4:gen", "p1", "p2", "i1", "i2"]);
  });

  it("French variant: BOM, « ; », CRLF, JJ/MM/AAAA, decimal comma, French labels, the fiscal year on every line", () => {
    const csv = coproAccountsCsv(2027, rows, "fr");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe(COPRO_FR_HEADER.join(";"));
    expect(lines).toHaveLength(rows.length + 2);
    expect(lines.at(-1)).toBe("");
    expect(lines[1]).toBe("2027;Appels de charges;01/01/2027;Provisions;Provisions T1 2027;;Charges générales;A1;Mme A;;;1200,50;;");
    expect(lines[2]).toBe("2027;Appels de charges;01/01/2027;Provisions;Provisions T1 2027;;Fonds de travaux;A1;Mme A;;;60,03;;");
    // A regularisation issued the year after belongs to the fiscal year; a credit stays a negative number.
    expect(lines[5]).toBe("2027;Appels de charges;01/02/2028;Régularisation;Régularisation 2027;;Charges générales;A2;M. B;;;-12,34;;");
    expect(lines[6]).toBe("2027;Encaissements;15/01/2027;Virement;;;;;Mme A;;VIR 1;1500,00;;");
    // A cancelled payment is kept, marked; a label starting with « = » can't run as a formula.
    expect(lines[7]).toBe("2027;Encaissements;16/01/2027;Chèque;'=SUM(A1);;;;M. B;;CHQ 7;999,99;18/01/2027;");
    // A supplier containing the separator is quoted; category and key of the invoice.
    expect(lines[8]).toBe('2027;Factures fournisseurs;10/02/2027;Facture;Entretien ascenseur;Ascenseur;Ascenseur;;;"Otis; Maroc";F-12;2400,00;;20/02/2027');
    expect(lines[9]).toBe("2027;Factures fournisseurs;01/03/2027;Facture;Jardinier;Jardins;Charges générales;;;Vert SARL;;600,00;;");
  });

  it("machine variant: no BOM, « , », ISO days, centimes, codes and ids", () => {
    const csv = coproAccountsCsv(2027, rows, "machine");
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe(COPRO_MACHINE_HEADER.join(","));
    expect(lines[1]).toBe("2027,CALL,2027-01-01,PROVISIONAL,Provisions T1 2027,,Charges générales,A1,Mme A,,,120050,,,c1:gen");
    expect(lines[2]).toContain(",WORKS_FUND,");
    expect(lines[7]).toBe("2027,PAYMENT,2027-01-16,CHEQUE,'=SUM(A1),,,,M. B,,CHQ 7,99999,2027-01-18,,p2");
    expect(lines[8]).toBe("2027,INVOICE,2027-02-10,INVOICE,Entretien ascenseur,ELEVATOR,Ascenseur,,,Otis; Maroc,F-12,240000,,2027-02-20,i1");
  });

  it("totals: called (credits included), received without the cancelled payments, invoiced by category, called by key", () => {
    expect(coproExportTotals(rows)).toEqual({
      calledCents: 120_050 + 6_003 + 80_000 + 79_950 - 1_234,
      receivedCents: 150_000,
      invoicedCents: 300_000,
      byCategory: { ELEVATOR: 240_000, GARDEN: 60_000 },
      byKey: { "Charges générales": 120_050 + 80_000 + 79_950 - 1_234, [WORKS_FUND_KEY]: 6_003 },
    });
  });

  it("a call item's lines: one per key, the fonds de travaux apart, adding up to the item", () => {
    const name = (id: string) => ({ g: "Charges générales", l: "Ascenseur" })[id] ?? id;
    expect(callItemLines({ amountCents: 126_053, worksFundCents: 6_003, detail: { g: 100_000, l: 20_050 } }, name)).toEqual([
      { keyName: "Charges générales", amountCents: 100_000 },
      { keyName: "Ascenseur", amountCents: 20_050 },
      { keyName: WORKS_FUND_KEY, amountCents: 6_003 },
    ]);
    // A regularisation item: signed parts, no fonds de travaux; zero parts left out.
    expect(callItemLines({ amountCents: -500, worksFundCents: 0, detail: { g: 1_000, l: -1_500, z: 0 } }, name)).toEqual([
      { keyName: "Charges générales", amountCents: 1_000 },
      { keyName: "Ascenseur", amountCents: -1_500 },
    ]);
    // Whatever the detail says, the lines add up to the item.
    const odd = callItemLines({ amountCents: 1_000, worksFundCents: 0, detail: { g: 900 } }, name);
    expect(odd.reduce((s, l) => s + l.amountCents, 0)).toBe(1_000);
    expect(odd.at(-1)).toEqual({ keyName: "?", amountCents: 100 });
  });

  it("refuses an amount that is not whole centimes; an empty year is just the header", () => {
    expect(() => coproAccountsCsv(2027, [row({ amountCents: 1.5 })], "fr")).toThrow(RangeError);
    expect(coproAccountsCsv(2027, [], "machine")).toBe(`${COPRO_MACHINE_HEADER.join(",")}\r\n`);
  });
});
