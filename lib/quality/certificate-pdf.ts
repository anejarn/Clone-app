import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { BRAND, FR_DATE, INK, isoToFr, M, MUTED, pdfSafe, W, Writer } from "../finance/statement-pdf";
import type { StatementBranding } from "../finance/statement";
import { CHECK_LABEL, type ComplianceResult } from "./compliance";

/**
 * The compliance certificate of a home (Lot 11, « certificat de conformité »), drawn like the statements
 * (lib/finance/statement-pdf.ts: A4, French, Helvetica): the four checks of lib/quality/compliance.ts with their
 * status, the verdict, the date. Generated on demand from the live data (never stored): it is true on the day it says.
 */

export interface CertificateData {
  branding: StatementBranding;
  owner: { name: string };
  listing: { title: string; address: string; city: string };
  /** yyyy-MM-dd. */
  today: string;
  result: ComplianceResult;
  reference: string;
}

const STATUS_LABEL = { OK: "Conforme", WARNING: "À surveiller", MISSING: "Non conforme" } as const;
const STATUS_COLOR = { OK: rgb(0.1, 0.5, 0.25), WARNING: rgb(0.7, 0.45, 0.05), MISSING: rgb(0.75, 0.15, 0.15) } as const;

export async function renderCertificatePdf(d: CertificateData, generatedAt: Date): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const org = d.branding.legalName || d.branding.name;
  doc.setTitle(`Certificat de conformité - ${d.listing.title}`);
  doc.setAuthor(org);
  doc.setCreator("Sigma");
  doc.setProducer("Sigma (pdf-lib)");
  doc.setLanguage("fr-FR");
  doc.setCreationDate(generatedAt);
  doc.setModificationDate(generatedAt);
  const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  w.y -= 4;
  w.text(org, M, 14, { bold: true, color: BRAND, w: W });
  for (const l of [d.branding.legalAddress, d.branding.ice && `ICE : ${d.branding.ice}`, d.branding.rcNumber && `RC : ${d.branding.rcNumber}`].filter(Boolean)) {
    w.y -= 11;
    w.text(l, M, 8, { color: MUTED, w: W });
  }
  w.y -= 30;
  w.text("Certificat de conformité du logement", M, 16, { bold: true, w: W });
  w.y -= 8;
  w.line(`Logement : ${d.listing.title} - ${d.listing.address}, ${d.listing.city}`, 9.5);
  w.line(`Propriétaire : ${d.owner.name}`, 9.5);
  w.line(`Situation au ${isoToFr(d.today)} · référence ${d.reference}`, 9.5);
  w.y -= 6;
  w.rule(INK);
  w.y -= 6;
  for (const c of d.result.checks) {
    w.ensure(40);
    w.y -= 16;
    w.text(CHECK_LABEL[c.key], M, 10.5, { bold: true, w: 300 });
    w.text(STATUS_LABEL[c.status], M + 300, 10.5, { bold: true, color: STATUS_COLOR[c.status], w: W - 300, align: "right" });
    w.para(c.detail, 8.5, { color: MUTED });
  }
  w.y -= 14;
  w.rule(INK);
  w.y -= 6;
  w.para(
    d.result.compliant
      ? `${org} atteste qu'à cette date le logement est en règle sur les quatre points ci-dessus.`
      : `À cette date, le logement n'est pas en règle sur tous les points ci-dessus : ${org} vous tient informé des démarches en cours.`,
    10,
    { bold: true },
  );
  w.y -= 8;
  w.para("Établi d'après les données de l'application Sigma (autorisation 80-14, fiches voyageurs déclarées à la DGSN, taxe de séjour clôturée, attestation d'assurance du coffre-fort). Valable à la date indiquée.", 7.5, { color: MUTED });
  w.pages.forEach((p, i) => {
    const foot = pdfSafe(w.font, `${org} · Certificat ${d.reference} · édité le ${FR_DATE.format(generatedAt)} · page ${i + 1} / ${w.pages.length}`);
    p.drawText(foot.slice(0, 140), { x: M, y: M - 10, size: 7, font: w.font, color: MUTED });
  });
  return doc.save({ useObjectStreams: false });
}

export const certificateFileName = (title: string, today: string) =>
  `certificat_${today}_${title.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "logement"}.pdf`;
