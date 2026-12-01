import { PDFDocument, StandardFonts } from "pdf-lib";
import { formatStatementMad, M, MUTED, W, Writer } from "../finance/statement-pdf";

/**
 * The receipt of an online payment (V2-1), drawn with the statements' writer (A4, Helvetica, « 1 234,50 MAD »,
 * JJ/MM/AAAA). Labels in the payer's language for Latin-script languages; the caller gives the French ones for Arabic
 * (the standard fonts can't print it — an embedded Arabic font is for later). Pure: the same data gives the same pages.
 * Never any card data: there is none to print.
 */

export interface ReceiptLabels {
  title: string;
  number: string;
  date: string;
  payer: string;
  object: string;
  part: { DEPOSIT: string; BALANCE: string; FULL: string };
  amount: string;
  method: string;
  reference: string;
  refunds: string;
  net: string;
  footer: string;
}

export interface ReceiptData {
  organization: { name: string; legalName?: string; legalAddress?: string; ice?: string; rcNumber?: string; taxIdNumber?: string };
  /** « RC-000042 ». */
  number: string;
  /** JJ/MM/AAAA. */
  date: string;
  payerName: string;
  object: string;
  part: "DEPOSIT" | "BALANCE" | "FULL" | null;
  amountCents: number;
  methodLabel: string;
  providerRef: string;
  refunds: { date: string; amountCents: number }[];
}

export async function renderReceiptPdf(d: ReceiptData, l: ReceiptLabels, at: Date): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const author = d.organization.legalName || d.organization.name;
  doc.setTitle(`${l.title} ${d.number}`);
  doc.setAuthor(author);
  doc.setCreator("Sigma");
  doc.setProducer("Sigma (pdf-lib)");
  doc.setCreationDate(at);
  doc.setModificationDate(at);
  const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  w.y -= 4;
  w.text(author, M, 14, { bold: true, w: W });
  const legal = [d.organization.legalAddress, d.organization.ice && `ICE : ${d.organization.ice}`, d.organization.rcNumber, d.organization.taxIdNumber && `IF : ${d.organization.taxIdNumber}`].filter(Boolean) as string[];
  for (const x of legal) {
    w.y -= 11;
    w.text(x, M, 8, { color: MUTED, w: W });
  }
  w.y -= 30;
  w.text(l.title, M, 18, { bold: true, w: W });
  w.y -= 8;
  w.line(`${l.number} ${d.number}`, 11, { bold: true });
  const rows: [string, string][] = [
    [l.date, d.date],
    [l.payer, d.payerName || "-"],
    [l.object, d.part ? `${l.part[d.part]} · ${d.object}` : d.object],
    [l.amount, formatStatementMad(d.amountCents)],
    [l.method, d.methodLabel || "-"],
    [l.reference, d.providerRef || "-"],
  ];
  w.y -= 8;
  for (const [k, v] of rows) w.row([{ w: 170 }, { w: W - 170 }], [k, v], 10, false);
  if (d.refunds.length) {
    w.y -= 12;
    w.line(l.refunds, 11, { bold: true });
    for (const r of d.refunds) w.row([{ w: 170 }, { w: W - 170 }], [r.date, `- ${formatStatementMad(r.amountCents)}`], 10);
    w.y -= 4;
    w.row([{ w: 170 }, { w: W - 170 }], [l.net, formatStatementMad(d.amountCents - d.refunds.reduce((s, r) => s + r.amountCents, 0))], 10, true);
  }
  w.y -= 24;
  w.para(l.footer.replaceAll("{organization}", author), 8, { color: MUTED });
  return doc.save();
}
