import { PDFDocument, StandardFonts } from "pdf-lib";
import { BRAND, FR_DATE, formatAmount, formatStatementMad, INK, isoToFr, M, MUTED, pdfSafe, W, Writer, type Col } from "../finance/statement-pdf";
import { fill, pdfLanguageTag, pdfMessages, pdfMonthLabel, type DocLocale } from "../i18n/documents";
import { formatTimeOfDay } from "../operations/schedule";
import type { PartnerStatement } from "./statement";

/**
 * The PDF of a partner's monthly statement (V2-2), drawn with the owner statements' writer (lib/finance/statement-pdf.ts:
 * A4, Helvetica, « 1 234,50 MAD », JJ/MM/AAAA), in the partner's language (French, English, Spanish; Arabic: French —
 * lib/i18n/documents). One line per service carried out in the month — the conciergerie's requests and the jobs done at
 * residents' — with the partner's price and whether it is paid, then the total, the part paid and the part still due.
 * Pure.
 */

export interface PartnerStatementPdfInput {
  organization: { name: string; legalName?: string; legalAddress?: string; ice?: string };
  partnerName: string;
  statement: PartnerStatement;
}

const COLS: Col[] = [{ w: 60 }, { w: 70 }, { w: 215 }, { w: 40, align: "right" }, { w: 75, align: "right" }, { w: 55, align: "right" }];

export async function renderPartnerStatementPdf(d: PartnerStatementPdfInput, generatedAt: Date, locale: DocLocale = "fr"): Promise<Uint8Array> {
  const p = pdfMessages(locale);
  const t = p.partnerStatement;
  const doc = await PDFDocument.create();
  const org = d.organization.legalName || d.organization.name;
  const s = d.statement;
  const month = pdfMonthLabel(s.month, locale);
  doc.setTitle(fill(t.docTitle, { month: s.month, partner: d.partnerName }));
  doc.setAuthor(org);
  doc.setCreator("Sigma");
  doc.setProducer("Sigma (pdf-lib)");
  doc.setLanguage(pdfLanguageTag(locale));
  doc.setCreationDate(generatedAt);
  doc.setModificationDate(generatedAt);
  const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  w.y -= 4;
  w.text(org, M, 14, { bold: true, color: BRAND, w: W });
  for (const l of [d.organization.legalAddress, d.organization.ice && fill(p.ice, { ice: d.organization.ice })].filter(Boolean) as string[]) {
    w.y -= 11;
    w.text(l, M, 8, { color: MUTED, w: W });
  }
  w.y -= 30;
  w.text(fill(t.heading, { month }), M, 16, { bold: true, w: W });
  w.y -= 8;
  w.line(fill(t.partner, { partner: d.partnerName }), 9.5);
  w.line(fill(s.count > 1 ? t.countMany : t.countOne, { n: s.count }), 9.5, { color: MUTED });
  w.y -= 6;
  w.row(COLS, [t.colDate, t.colRef, t.colService, t.colPersons, t.colAmount, t.colPaid], 8, true);
  w.rule(INK);
  if (s.lines.length === 0) w.line(t.none, 9, { color: MUTED });
  for (const l of s.lines) {
    // A job at a resident's has no number of persons; it is named as such.
    const resident = l.source === "RESIDENT";
    w.row(COLS, [isoToFr(l.serviceDate), l.reference, resident ? `${l.title} (${t.resident})` : `${l.title} (${formatTimeOfDay(l.startMinutes)})`, resident ? "-" : String(l.persons), formatAmount(l.partnerTotalCents), l.paid ? t.yes : t.no], 8);
  }
  w.rule();
  w.y -= 6;
  w.row([{ w: 440 }, { w: 75, align: "right" }], [t.total, formatStatementMad(s.totalCents)], 9.5, true);
  w.row([{ w: 440 }, { w: 75, align: "right" }], [t.paid, formatStatementMad(s.paidCents)], 9);
  w.row([{ w: 440 }, { w: 75, align: "right" }], [t.due, formatStatementMad(s.dueCents)], 9.5, true);
  w.y -= 14;
  w.para(fill(t.legal, { org }), 7.5, { color: MUTED });
  const label = fill(t.footer, { month: s.month });
  w.pages.forEach((page, i) => {
    const foot = pdfSafe(w.font, fill(p.footer, { org, label, date: FR_DATE.format(generatedAt), page: i + 1, pages: w.pages.length }));
    page.drawText(foot.slice(0, 140), { x: M, y: M - 10, size: 7, font: w.font, color: MUTED });
  });
  return doc.save({ useObjectStreams: false });
}
