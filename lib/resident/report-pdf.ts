import { PDFDocument, StandardFonts } from "pdf-lib";
import { FR_DATE, formatStatementMad, M, MUTED, pdfSafe, W, Writer } from "../finance/statement-pdf";

/**
 * Services aux résidents (V2-6): the report of a job done at a resident's apartment — the remote-monitoring visit
 * report (« rapport de visite ») sent to residents living abroad, and the intervention report of any other service.
 * Drawn with the statements' writer (A4, French, Helvetica, JJ/MM/AAAA, « 1 234,50 MAD »). Photos (JPEG, PNG) are
 * printed as thumbnails, three a row; others are only counted (the portal page shows them all). Pure: the same data
 * gives the same pages.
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
}

const isoToFr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const MARRAKECH = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Casablanca", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export async function renderResidentReportPdf(d: ResidentReportInput, at: Date): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const author = d.organization.legalName || d.organization.name;
  doc.setTitle(`${d.kindLabel} - ${d.reference}`);
  doc.setAuthor(author);
  doc.setCreator("Sigma");
  doc.setProducer("Sigma (pdf-lib)");
  doc.setLanguage("fr-FR");
  doc.setCreationDate(at);
  doc.setModificationDate(at);
  const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  w.y -= 4;
  w.text(author, M, 14, { bold: true, w: W });
  for (const l of [d.organization.legalAddress, d.organization.ice && `ICE : ${d.organization.ice}`].filter(Boolean) as string[]) {
    w.y -= 11;
    w.text(l, M, 8, { color: MUTED, w: W });
  }
  w.y -= 26;
  w.text(d.kindLabel, M, 16, { bold: true, w: W });
  w.y -= 6;
  w.line(`${d.title} · ${d.reference}`, 11, { bold: true });
  w.line(`${d.copropriete.name}${d.copropriete.address ? ` - ${d.copropriete.address}` : ""}${d.copropriete.city ? `, ${d.copropriete.city}` : ""} · ${d.lot}`, 9, { color: MUTED });
  w.line(`Résident : ${d.residentName}`, 9.5);
  if (d.serviceDate) w.line(`Date prévue : ${isoToFr(d.serviceDate)}${d.window ? ` (${d.window})` : ""}`, 9.5);
  if (d.doneAt) w.line(`Réalisé le : ${MARRAKECH.format(d.doneAt).replace(" ", " à ").replace(",", "")}${d.doneBy ? ` par ${d.doneBy}` : ""}`, 9.5);
  if (d.amountCents !== null) w.line(`Montant facturé : ${formatStatementMad(d.amountCents)}`, 9.5);
  if (d.checklist.length) {
    w.y -= 10;
    w.line("Points contrôlés", 12, { bold: true });
    for (const c of d.checklist) w.para(`${c.checked ? "[x]" : "[ ]"} ${c.label}${c.photos ? ` (${c.photos} photo${c.photos > 1 ? "s" : ""})` : ""}`, 9.5);
  }
  if (d.workNote.trim()) {
    w.y -= 10;
    w.line("Observations", 12, { bold: true });
    for (const p of d.workNote.split(/\n+/)) if (p.trim()) w.para(p, 9.5);
  }
  if (d.photos.length) {
    w.y -= 10;
    w.line(`Photos (${d.photos.length})`, 12, { bold: true });
    const size = (W - 2 * 10) / 3;
    let col = 0;
    let skipped = 0;
    for (const p of d.photos) {
      let img;
      try {
        img = p.contentType === "image/png" ? await doc.embedPng(p.bytes) : p.contentType === "image/jpeg" ? await doc.embedJpg(p.bytes) : null;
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
    if (skipped) w.line(`${skipped} photo(s) consultable(s) dans votre espace en ligne.`, 8.5, { color: MUTED });
  }
  w.y -= 14;
  w.para("Rapport établi à partir de la check-list et des photos prises sur place. Le détail et toutes les photos sont dans votre espace en ligne.", 7.5, { color: MUTED });
  w.pages.forEach((page, i) => {
    const foot = pdfSafe(w.font, `${author} · ${d.reference} · édité le ${FR_DATE.format(at)} · page ${i + 1} / ${w.pages.length}`);
    page.drawText(foot.slice(0, 150), { x: M, y: M - 10, size: 7, font: w.font, color: MUTED });
  });
  return doc.save({ useObjectStreams: false });
}
