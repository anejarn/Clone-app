import { PDFDocument, StandardFonts } from "pdf-lib";
import { BRAND, FR_DATE, formatAmount, formatStatementMad, INK, isoToFr, M, MUTED, pdfSafe, W, Writer, type Col } from "../finance/statement-pdf";
import { monthLabel } from "../finance/months";
import { formatTimeOfDay } from "../operations/schedule";
import type { PartnerStatement } from "./statement";

/**
 * The PDF of a partner's monthly statement (V2-2), drawn with the owner statements' writer (lib/finance/statement-pdf.ts:
 * A4, French, Helvetica, « 1 234,50 MAD », JJ/MM/AAAA). One line per service carried out in the month, with the
 * partner's price and whether it is paid, then the total, the part paid and the part still due. Pure.
 */

export interface PartnerStatementPdfInput {
  organization: { name: string; legalName?: string; legalAddress?: string; ice?: string };
  partnerName: string;
  statement: PartnerStatement;
}

const COLS: Col[] = [{ w: 60 }, { w: 70 }, { w: 215 }, { w: 40, align: "right" }, { w: 75, align: "right" }, { w: 55, align: "right" }];

export async function renderPartnerStatementPdf(d: PartnerStatementPdfInput, generatedAt: Date): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const org = d.organization.legalName || d.organization.name;
  const s = d.statement;
  doc.setTitle(`Relevé partenaire ${s.month} - ${d.partnerName}`);
  doc.setAuthor(org);
  doc.setCreator("Sigma");
  doc.setProducer("Sigma (pdf-lib)");
  doc.setLanguage("fr-FR");
  doc.setCreationDate(generatedAt);
  doc.setModificationDate(generatedAt);
  const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  w.y -= 4;
  w.text(org, M, 14, { bold: true, color: BRAND, w: W });
  for (const l of [d.organization.legalAddress, d.organization.ice && `ICE : ${d.organization.ice}`].filter(Boolean) as string[]) {
    w.y -= 11;
    w.text(l, M, 8, { color: MUTED, w: W });
  }
  w.y -= 30;
  w.text(`Relevé des prestations - ${monthLabel(s.month)}`, M, 16, { bold: true, w: W });
  w.y -= 8;
  w.line(`Partenaire : ${d.partnerName}`, 9.5);
  w.line(`${s.count} prestation${s.count > 1 ? "s" : ""} réalisée${s.count > 1 ? "s" : ""} dans le mois (date de la prestation).`, 9.5, { color: MUTED });
  w.y -= 6;
  w.row(COLS, ["Date", "Réf.", "Prestation", "Pers.", "Montant (MAD)", "Payé"], 8, true);
  w.rule(INK);
  if (s.lines.length === 0) w.line("Aucune prestation réalisée ce mois-ci.", 9, { color: MUTED });
  for (const l of s.lines) {
    w.row(COLS, [isoToFr(l.serviceDate), l.reference, `${l.title} (${formatTimeOfDay(l.startMinutes)})`, String(l.persons), formatAmount(l.partnerTotalCents), l.paid ? "oui" : "non"], 8);
  }
  w.rule();
  w.y -= 6;
  w.row([{ w: 440 }, { w: 75, align: "right" }], ["Total du mois", formatStatementMad(s.totalCents)], 9.5, true);
  w.row([{ w: 440 }, { w: 75, align: "right" }], ["Déjà payé", formatStatementMad(s.paidCents)], 9);
  w.row([{ w: 440 }, { w: 75, align: "right" }], ["Reste dû", formatStatementMad(s.dueCents)], 9.5, true);
  w.y -= 14;
  w.para(`Montants en dirhams (MAD) : le prix convenu avec ${org} pour chaque prestation. Établi d'après les données de l'application Sigma.`, 7.5, { color: MUTED });
  w.pages.forEach((p, i) => {
    const foot = pdfSafe(w.font, `${org} · Relevé partenaire ${s.month} · édité le ${FR_DATE.format(generatedAt)} · page ${i + 1} / ${w.pages.length}`);
    p.drawText(foot.slice(0, 140), { x: M, y: M - 10, size: 7, font: w.font, color: MUTED });
  });
  return doc.save({ useObjectStreams: false });
}
