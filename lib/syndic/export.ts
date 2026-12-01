import { frAmount } from "../finance/csv";

/**
 * Accounting export of a copropriété (V2-5), per fiscal year: one CSV journal of its calls (one line per lot, owner
 * and key — the fonds de travaux apart), the payments received and the supplier invoices (category, key). These are
 * the copropriété's own accounts (copro_* tables): nothing of the organization's journal (financial_entries) is in it,
 * and nothing of it is in the organization's export (lib/finance/csv.ts).
 *
 * Two variants, as the organization's export: **fr** (Excel in French, the accountant): UTF-8 with BOM, « ; », CRLF,
 * dates JJ/MM/AAAA, amounts in dirhams with a decimal comma, French headers and labels; **machine**: UTF-8, « , »
 * (RFC 4180), ISO days, integer centimes, codes and ids. Text cells starting with = + - @ or a tab are prefixed with
 * « ' » (CSV injection: labels and suppliers are typed by people). Pure.
 */

export type CoproExportVariant = "fr" | "machine";
export type CoproJournal = "CALL" | "PAYMENT" | "INVOICE";

export interface CoproExportRow {
  journal: CoproJournal;
  /** yyyy-MM-dd: the call's issue date, the day the payment was received, the invoice's date. */
  date: string;
  /** CALL: PROVISIONAL, REGULARISATION, EXCEPTIONAL; PAYMENT: TRANSFER, CHEQUE, CASH; INVOICE: "INVOICE". */
  kind: string;
  label: string;
  /** INVOICE: its expense category; else "". */
  category: string;
  /** CALL: the key of this part (WORKS_FUND for the fonds de travaux); INVOICE: its budget line's key (else the general key). */
  keyName: string;
  lotNumber: string;
  ownerName: string;
  supplier: string;
  /** Payment reference, invoice number. */
  reference: string;
  /** Signed centimes: a call line (negative: a credit of a regularisation), a payment received, an invoice. */
  amountCents: number;
  /** yyyy-MM-dd when a payment was cancelled / an invoice paid, else "". */
  cancelledOn: string;
  paidOn: string;
  id: string;
}

export const WORKS_FUND_KEY = "WORKS_FUND";

const JOURNAL_FR: Record<CoproJournal, string> = { CALL: "Appels de charges", PAYMENT: "Encaissements", INVOICE: "Factures fournisseurs" };
const KIND_FR: Record<string, string> = { PROVISIONAL: "Provisions", REGULARISATION: "Régularisation", EXCEPTIONAL: "Appel exceptionnel", TRANSFER: "Virement", CHEQUE: "Chèque", CASH: "Espèces", INVOICE: "Facture" };
const CATEGORY_FR: Record<string, string> = { MAINTENANCE: "Entretien", CLEANING: "Nettoyage", ELECTRICITY: "Électricité", WATER: "Eau", ELEVATOR: "Ascenseur", POOL: "Piscine", GARDEN: "Jardins", SECURITY: "Gardiennage et sécurité", INSURANCE: "Assurance", MANAGEMENT_FEES: "Honoraires du syndic", WORKS: "Travaux", OTHER: "Autre" };

export const COPRO_FR_HEADER = ["Exercice", "Journal", "Date", "Type", "Libellé", "Catégorie", "Clé de répartition", "Lot", "Copropriétaire", "Fournisseur", "Référence", "Montant (MAD)", "Annulé le", "Payé le"] as const;
export const COPRO_MACHINE_HEADER = ["year", "journal", "date", "kind", "label", "category", "key", "lot", "owner", "supplier", "reference", "amount_cents", "cancelled_on", "paid_on", "id"] as const;

const BOM = "\uFEFF";
const frDay = (iso: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");

function textCell(value: string, sep: string): string {
  let s = value ?? "";
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return s.includes(sep) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const ORDER: Record<CoproJournal, number> = { CALL: 0, PAYMENT: 1, INVOICE: 2 };

/** The rows in the export's order: journal (calls, payments, invoices), then date, then lot, owner, key, id. */
export function sortCoproRows(rows: readonly CoproExportRow[]): CoproExportRow[] {
  const c = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });
  return [...rows].sort((a, b) => ORDER[a.journal] - ORDER[b.journal] || a.date.localeCompare(b.date) || c.compare(a.label, b.label) || c.compare(a.lotNumber, b.lotNumber) || c.compare(a.ownerName, b.ownerName) || c.compare(a.keyName, b.keyName) || a.id.localeCompare(b.id));
}

export function coproAccountsCsv(year: number, rows: readonly CoproExportRow[], variant: CoproExportVariant): string {
  const sorted = sortCoproRows(rows);
  for (const r of sorted) if (!Number.isSafeInteger(r.amountCents)) throw new RangeError(`not an amount of centimes: ${r.amountCents}`);
  if (variant === "fr") {
    const sep = ";";
    const lines = [COPRO_FR_HEADER.map((h) => textCell(h, sep)).join(sep)];
    for (const r of sorted) {
      lines.push(
        [
          String(year),
          textCell(JOURNAL_FR[r.journal], sep),
          frDay(r.date),
          textCell(KIND_FR[r.kind] ?? r.kind, sep),
          textCell(r.label, sep),
          textCell(CATEGORY_FR[r.category] ?? r.category, sep),
          textCell(r.keyName === WORKS_FUND_KEY ? "Fonds de travaux" : r.keyName, sep),
          textCell(r.lotNumber, sep),
          textCell(r.ownerName, sep),
          textCell(r.supplier, sep),
          textCell(r.reference, sep),
          frAmount(r.amountCents),
          frDay(r.cancelledOn),
          frDay(r.paidOn),
        ].join(sep),
      );
    }
    return BOM + lines.join("\r\n") + "\r\n";
  }
  const sep = ",";
  const lines = [COPRO_MACHINE_HEADER.join(sep)];
  for (const r of sorted) {
    lines.push([String(year), r.journal, r.date, r.kind, textCell(r.label, sep), r.category, textCell(r.keyName, sep), textCell(r.lotNumber, sep), textCell(r.ownerName, sep), textCell(r.supplier, sep), textCell(r.reference, sep), String(r.amountCents), r.cancelledOn, r.paidOn, textCell(r.id, sep)].join(sep));
  }
  return lines.join("\r\n") + "\r\n";
}

/** Totals of an export (tests, and the page's summary): called, received (cancelled payments left out), invoiced. */
export function coproExportTotals(rows: readonly CoproExportRow[]): { calledCents: number; receivedCents: number; invoicedCents: number; byCategory: Record<string, number>; byKey: Record<string, number> } {
  const t = { calledCents: 0, receivedCents: 0, invoicedCents: 0, byCategory: {} as Record<string, number>, byKey: {} as Record<string, number> };
  for (const r of rows) {
    if (r.journal === "CALL") {
      t.calledCents += r.amountCents;
      t.byKey[r.keyName] = (t.byKey[r.keyName] ?? 0) + r.amountCents;
    } else if (r.journal === "PAYMENT") {
      if (!r.cancelledOn) t.receivedCents += r.amountCents;
    } else {
      t.invoicedCents += r.amountCents;
      t.byCategory[r.category] = (t.byCategory[r.category] ?? 0) + r.amountCents;
    }
  }
  return t;
}

/**
 * The lines of one call item: one per key of its detail, one for its fonds de travaux; they add up to the item's
 * amount (an item whose detail doesn't explain its amount — never, by construction — gets a line « ? » for the rest,
 * so that the export always adds up to the calls).
 */
export function callItemLines(item: { amountCents: number; worksFundCents: number; detail: Record<string, number> }, keyName: (keyId: string) => string): { keyName: string; amountCents: number }[] {
  const lines: { keyName: string; amountCents: number }[] = [];
  let explained = 0;
  for (const [keyId, cents] of Object.entries(item.detail)) {
    if (!Number.isSafeInteger(cents) || cents === 0) continue;
    lines.push({ keyName: keyName(keyId), amountCents: cents });
    explained += cents;
  }
  if (item.worksFundCents) {
    lines.push({ keyName: WORKS_FUND_KEY, amountCents: item.worksFundCents });
    explained += item.worksFundCents;
  }
  if (explained !== item.amountCents) lines.push({ keyName: "?", amountCents: item.amountCents - explained });
  return lines;
}
