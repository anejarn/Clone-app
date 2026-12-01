import { PDFDocument, StandardFonts } from "pdf-lib";
import { FR_DATE, formatStatementMad, M, MUTED, pdfSafe, W, Writer } from "../finance/statement-pdf";
import { fill, pdfLanguageTag, pdfMessages, type DocLocale } from "../i18n/documents";

/**
 * Services aux résidents (V2-6): the report of a job done at a resident's apartment or an owner's home — the
 * remote-monitoring visit report (« rapport de visite ») sent to residents living abroad, and the intervention report
 * of any other service. Drawn with the statements' writer (A4, Helvetica, JJ/MM/AAAA, « 1 234,50 MAD »), in the
 * recipient's language (French, English, Spanish; Arabic: French — lib/i18n/documents). Photos (JPEG, PNG) are printed
 * as thumbnails, three a row; others are only counted (the portal page shows them all). Pure: the same data gives the
 * same pages. The check-list's labels and the observations are printed as typed (never translated).
 */

export interface ReportPhoto {
  bytes: Uint8Array;
  contentType: string;
}

export interface ResidentReportInput {
  organization: { name: string; legalName?: string; legalAddress?: string; ice?: string };
  reference: string;
  kindLabel: string;
  title: string;
  copropriete: { name: string; address: string; city: string };
  lot: string;
  residentName: string;
  /** yyyy-MM-dd and « 09:00–12:00 ». */
  serviceDate: string | null;
  window: string | null;
  doneAt: Date | null;
  /** The agent or the partner who did it. */
  doneBy: string | null;
  checklist: { label: string; checked: boolean; photos: number }[];
  workNote: string;
  photos: ReportPhoto[];
  /** What the resident is billed (null: not shown). */
  amountCents: number | null;
  /** The person is the owner of a managed home (« Propriétaire »), not a copropriétaire (« Résident »). */
  owner?: boolean;
}

const isoToFr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const MARRAKECH = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Casablanca", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export async function renderResidentReportPdf(d: ResidentReportInput, at: Date, locale: DocLocale = "fr"): Promise<Uint8Array> {
  const p = pdfMessages(locale);
  const t = p.report;
  const doc = await PDFDocument.create();
  const author = d.organization.legalName || d.organization.name;
  doc.setTitle(`${d.kindLabel} - ${d.reference}`);
  doc.setAuthor(author);
  doc.setCreator("Sigma");
  doc.setProducer("Sigma (pdf-lib)");
  doc.setLanguage(pdfLanguageTag(locale));
  doc.setCreationDate(at);
  doc.setModificationDate(at);
  const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  w.y -= 4;
  w.text(author, M, 14, { bold: true, w: W });
  for (const l of [d.organization.legalAddress, d.organization.ice && fill(p.ice, { ice: d.organization.ice })].filter(Boolean) as string[]) {
    w.y -= 11;
    w.text(l, M, 8, { color: MUTED, w: W });
  }
  w.y -= 26;
  w.text(d.kindLabel, M, 16, { bold: true, w: W });
  w.y -= 6;
  w.line(`${d.title} · ${d.reference}`, 11, { bold: true });
  w.line(`${d.copropriete.name}${d.copropriete.address ? ` - ${d.copropriete.address}` : ""}${d.copropriete.city ? `, ${d.copropriete.city}` : ""}${d.lot ? ` · ${d.lot}` : ""}`, 9, { color: MUTED });
  w.line(fill(d.owner ? t.owner : t.resident, { name: d.residentName }), 9.5);
  if (d.serviceDate) w.line(`${fill(t.planned, { date: isoToFr(d.serviceDate) })}${d.window ? ` (${d.window})` : ""}`, 9.5);
  if (d.doneAt) w.line(`${fill(t.done, { date: MARRAKECH.format(d.doneAt).replace(" ", p.at).replace(",", "") })}${d.doneBy ? fill(t.doneBy, { name: d.doneBy }) : ""}`, 9.5);
  if (d.amountCents !== null) w.line(fill(t.amount, { amount: formatStatementMad(d.amountCents) }), 9.5);
  if (d.checklist.length) {
    w.y -= 10;
    w.line(t.checklist, 12, { bold: true });
    for (const c of d.checklist) w.para(`${c.checked ? "[x]" : "[ ]"} ${c.label}${c.photos ? fill(c.photos > 1 ? t.photoMany : t.photoOne, { n: c.photos }) : ""}`, 9.5);
  }
  if (d.workNote.trim()) {
    w.y -= 10;
    w.line(t.notes, 12, { bold: true });
    for (const x of d.workNote.split(/\n+/)) if (x.trim()) w.para(x, 9.5);
  }
  if (d.photos.length) {
    w.y -= 10;
    w.line(fill(t.photos, { n: d.photos.length }), 12, { bold: true });
    const size = (W - 2 * 10) / 3;
    let col = 0;
    let skipped = 0;
    for (const ph of d.photos) {
      let img;
      try {
        img = ph.contentType === "image/png" ? await doc.embedPng(ph.bytes) : ph.contentType === "image/jpeg" ? await doc.embedJpg(ph.bytes) : null;
      } catch {
        img = null;
      }
      if (!img) {
        skipped += 1;
        continue;
      }
      if (col === 0) {
        w.ensure(size + 10);
        w.y -= size + 8;
      }
      const scale = Math.min(size / img.width, size / img.height);
      w.page.drawImage(img, { x: M + col * (size + 10), y: w.y, width: img.width * scale, height: img.height * scale });
      col = (col + 1) % 3;
    }
    if (skipped) w.line(fill(t.skipped, { n: skipped }), 8.5, { color: MUTED });
  }
  w.y -= 14;
  w.para(t.legal, 7.5, { color: MUTED });
  w.pages.forEach((page, i) => {
    const foot = pdfSafe(w.font, fill(p.footer, { org: author, label: d.reference, date: FR_DATE.format(at), page: i + 1, pages: w.pages.length }));
    page.drawText(foot.slice(0, 150), { x: M, y: M - 10, size: 7, font: w.font, color: MUTED });
  });
  return doc.save({ useObjectStreams: false });
}
