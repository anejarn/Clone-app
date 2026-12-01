import { PDFDocument, StandardFonts } from "pdf-lib";
import { BRAND, FR_DATE, formatAmount, formatStatementMad, INK, isoToFr, M, MUTED, pdfSafe, W, Writer, type Col } from "../finance/statement-pdf";
import { bpsText, type Majority, type TallyResult } from "./votes";

/**
 * The syndic's PDFs (V2-5), drawn with the statements' writer (lib/finance/statement-pdf.ts: A4, French, Helvetica,
 * « 1 234,50 MAD », JJ/MM/AAAA): the convocation to an assemblée générale, its procès-verbal (results computed on the
 * server and frozen at closing), a reminder letter (relance). Pure: the same data gives the same pages. The wording is
 * a working draft: the legal mentions of a convocation and a PV are to be validated by a lawyer (docs/SYNDIC.md).
 */

export interface OrgHeader {
  name: string;
  legalName?: string;
  legalAddress?: string;
  ice?: string;
}

export const MAJORITY_LABEL: Record<Majority, string> = {
  SIMPLE: "Majorité simple (voix exprimées)",
  ABSOLUTE: "Majorité absolue",
  QUALIFIED: "Majorité qualifiée",
  DOUBLE: "Double majorité",
  UNANIMITY: "Unanimité",
};

export function majorityText(m: Majority, thresholdBps: number | null, headcountBps: number | null): string {
  if (m === "ABSOLUTE" && thresholdBps) return `${MAJORITY_LABEL[m]} : plus de ${bpsText(thresholdBps)} des tantièmes`;
  if (m === "QUALIFIED" && thresholdBps) return `${MAJORITY_LABEL[m]} : au moins ${bpsText(thresholdBps)} des tantièmes`;
  if (m === "DOUBLE" && thresholdBps && headcountBps) return `${MAJORITY_LABEL[m]} : au moins ${bpsText(thresholdBps)} des tantièmes et ${bpsText(headcountBps)} des copropriétaires`;
  return MAJORITY_LABEL[m];
}

const MARRAKECH_TIME = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Casablanca", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
export const dateTimeFr = (d: Date) => MARRAKECH_TIME.format(d).replace(" ", " à ").replace(",", "");

async function start(title: string, author: string, at: Date) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setAuthor(author);
  doc.setCreator("Sigma");
  doc.setProducer("Sigma (pdf-lib)");
  doc.setLanguage("fr-FR");
  doc.setCreationDate(at);
  doc.setModificationDate(at);
  const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  return { doc, w };
}

function header(w: Writer, org: OrgHeader, subtitle: string) {
  const name = org.legalName || org.name;
  w.y -= 4;
  w.text(name, M, 14, { bold: true, color: BRAND, w: W });
  for (const l of [`Syndic de ${subtitle}`, org.legalAddress, org.ice && `ICE : ${org.ice}`].filter(Boolean) as string[]) {
    w.y -= 11;
    w.text(l, M, 8, { color: MUTED, w: W });
  }
  w.y -= 26;
}

function footer(w: Writer, org: OrgHeader, label: string, at: Date) {
  const name = org.legalName || org.name;
  w.pages.forEach((p, i) => {
    const foot = pdfSafe(w.font, `${name} · ${label} · édité le ${FR_DATE.format(at)} · page ${i + 1} / ${w.pages.length}`);
    p.drawText(foot.slice(0, 150), { x: M, y: M - 10, size: 7, font: w.font, color: MUTED });
  });
}

export interface AssemblyPdfInput {
  organization: OrgHeader;
  copropriete: { name: string; address: string; city: string };
  assembly: { title: string; kind: "ORDINARY" | "EXTRAORDINARY"; scheduledAt: Date; place: string; visioUrl: string | null; voteOpensAt: Date | null; voteClosesAt: Date | null; quorumBps: number };
  resolutions: { position: number; title: string; description: string; keyName: string; majority: Majority; thresholdBps: number | null; headcountBps: number | null }[];
  documents: string[];
  /** The addressee (one convocation per copropriétaire), or null for the generic copy. */
  addressee?: { name: string; lots: string[] } | null;
}

/** The convocation: date, place or visio link, vote window, agenda (with each resolution's key and majority), documents. */
export async function renderConvocationPdf(d: AssemblyPdfInput, at: Date): Promise<Uint8Array> {
  const { doc, w } = await start(`Convocation - ${d.assembly.title}`, d.organization.legalName || d.organization.name, at);
  header(w, d.organization, `la copropriété ${d.copropriete.name}`);
  w.text(`Convocation à l'assemblée générale ${d.assembly.kind === "EXTRAORDINARY" ? "extraordinaire" : "ordinaire"}`, M, 16, { bold: true, w: W });
  w.y -= 6;
  w.line(d.assembly.title, 11, { bold: true });
  w.line(`${d.copropriete.name}${d.copropriete.address ? ` - ${d.copropriete.address}` : ""}${d.copropriete.city ? `, ${d.copropriete.city}` : ""}`, 9, { color: MUTED });
  if (d.addressee) {
    w.y -= 6;
    w.line(`Destinataire : ${d.addressee.name}${d.addressee.lots.length ? ` (lot${d.addressee.lots.length > 1 ? "s" : ""} ${d.addressee.lots.join(", ")})` : ""}`, 9.5);
  }
  w.y -= 8;
  w.line(`Date et heure : ${dateTimeFr(d.assembly.scheduledAt)}`, 10);
  if (d.assembly.place) w.line(`Lieu : ${d.assembly.place}`, 10);
  if (d.assembly.visioUrl) w.line(`Visioconférence : ${d.assembly.visioUrl}`, 10);
  if (d.assembly.voteOpensAt && d.assembly.voteClosesAt) {
    w.para(`Vote électronique : dans votre espace copropriétaire, du ${dateTimeFr(d.assembly.voteOpensAt)} au ${dateTimeFr(d.assembly.voteClosesAt)} (une voix par lot, pondérée par ses tantièmes ; un vote exprimé ne peut plus être modifié).`, 9.5);
  }
  w.para(`Quorum retenu : ${bpsText(d.assembly.quorumBps)} des tantièmes de la clé de chaque résolution.`, 9, { color: MUTED });
  w.y -= 10;
  w.line("Ordre du jour", 12, { bold: true });
  for (const r of d.resolutions) {
    w.y -= 4;
    w.para(`${r.position}. ${r.title}`, 10, { bold: true });
    if (r.description) w.para(r.description, 9);
    w.para(`Clé : ${r.keyName} · ${majorityText(r.majority, r.thresholdBps, r.headcountBps)}`, 8.5, { color: MUTED });
  }
  if (d.documents.length) {
    w.y -= 10;
    w.line("Documents joints (dans votre espace copropriétaire)", 11, { bold: true });
    for (const t of d.documents) w.line(`- ${t}`, 9);
  }
  w.y -= 14;
  w.para("Les règles de quorum et de majorité indiquées sont des paramètres de la copropriété à faire valider par un juriste (loi 18-00 modifiée par les lois 106-12 et 30-24).", 7.5, { color: MUTED });
  footer(w, d.organization, `Convocation ${d.copropriete.name}`, at);
  return doc.save({ useObjectStreams: false });
}

export interface MinutesPdfInput extends AssemblyPdfInput {
  closedAt: Date;
  results: (TallyResult & { position: number })[];
  lotsTotal: number;
}

const RESULT_COLS: Col[] = [{ w: 205 }, { w: 62, align: "right" }, { w: 62, align: "right" }, { w: 62, align: "right" }, { w: 55, align: "right" }, { w: 69 }];
const REASON: Record<TallyResult["reason"], string> = { ADOPTED: "Adoptée", NO_QUORUM: "Rejetée (quorum non atteint)", MAJORITY_NOT_REACHED: "Rejetée", HEADCOUNT_NOT_REACHED: "Rejetée (nombre de copropriétaires)" };

/** The procès-verbal: each resolution's votes in tantièmes, quorum, majority and result, as frozen at closing. */
export async function renderMinutesPdf(d: MinutesPdfInput, at: Date): Promise<Uint8Array> {
  const { doc, w } = await start(`Procès-verbal - ${d.assembly.title}`, d.organization.legalName || d.organization.name, at);
  header(w, d.organization, `la copropriété ${d.copropriete.name}`);
  w.text("Procès-verbal de l'assemblée générale", M, 16, { bold: true, w: W });
  w.y -= 6;
  w.line(d.assembly.title, 11, { bold: true });
  w.line(`${d.copropriete.name} · assemblée du ${dateTimeFr(d.assembly.scheduledAt)}${d.assembly.place ? ` · ${d.assembly.place}` : ""}`, 9, { color: MUTED });
  const end = d.assembly.voteClosesAt && d.assembly.voteClosesAt < d.closedAt ? d.assembly.voteClosesAt : d.closedAt;
  if (d.assembly.voteOpensAt) w.para(`Vote électronique ouvert du ${dateTimeFr(d.assembly.voteOpensAt)} au ${dateTimeFr(end)} ; résultats arrêtés le ${dateTimeFr(d.closedAt)}.`, 9);
  w.line(`Quorum retenu : ${bpsText(d.assembly.quorumBps)} des tantièmes. Lots de la copropriété : ${d.lotsTotal}.`, 9);
  w.y -= 8;
  w.row(RESULT_COLS, ["Résolution", "Pour", "Contre", "Abstention", "Quorum", "Résultat"], 8, true);
  w.rule(INK);
  for (const r of d.results) {
    const res = d.resolutions.find((x) => x.position === r.position);
    w.row(RESULT_COLS, [`${r.position}. ${res?.title ?? ""}`, String(r.forWeight), String(r.againstWeight), String(r.abstainWeight), r.quorumReached ? "atteint" : "non atteint", REASON[r.reason]], 8);
  }
  w.rule();
  for (const r of d.results) {
    const res = d.resolutions.find((x) => x.position === r.position)!;
    w.y -= 8;
    w.para(`${r.position}. ${res.title}`, 10, { bold: true });
    w.para(`${majorityText(r.majority, r.thresholdBps, r.headcountBps)} · clé : ${res.keyName} (${r.totalWeight} tantièmes).`, 8.5, { color: MUTED });
    w.para(`Pour : ${r.forWeight} · contre : ${r.againstWeight} · abstention : ${r.abstainWeight} tantièmes ; ${r.lotsVoted} lot${r.lotsVoted > 1 ? "s" : ""} ${r.lotsVoted > 1 ? "ont" : "a"} voté (${r.votedWeight} / ${r.totalWeight} tantièmes).${r.majority === "DOUBLE" ? ` Copropriétaires pour : ${r.forOwners} / ${r.totalOwners}.` : ""} Résultat : ${REASON[r.reason]}.`, 9);
  }
  w.y -= 14;
  w.para("Résultats calculés par l'application à partir des votes électroniques enregistrés (un vote par lot, non modifiable, journalisé). Les règles de quorum et de majorité sont des paramètres à faire valider par un juriste ; ce document est à signer par le président de séance et le secrétaire si la réglementation l'exige.", 7.5, { color: MUTED });
  footer(w, d.organization, `PV ${d.copropriete.name}`, at);
  return doc.save({ useObjectStreams: false });
}

export interface ReminderPdfInput {
  organization: OrgHeader;
  copropriete: { name: string; address: string; city: string };
  owner: { name: string };
  level: number;
  sentAt: Date;
  amountDueCents: number;
  lines: { callLabel: string; lotNumber: string; dueDate: string; outstandingCents: number }[];
}

const REMINDER_COLS: Col[] = [{ w: 230 }, { w: 70 }, { w: 90 }, { w: 125, align: "right" }];

/** A reminder letter (relance): what is overdue, call by call. */
export async function renderReminderPdf(d: ReminderPdfInput, at: Date): Promise<Uint8Array> {
  const { doc, w } = await start(`Relance - ${d.owner.name}`, d.organization.legalName || d.organization.name, at);
  header(w, d.organization, `la copropriété ${d.copropriete.name}`);
  w.text(`Relance n° ${d.level} - charges de copropriété impayées`, M, 15, { bold: true, w: W });
  w.y -= 6;
  w.line(`À l'attention de ${d.owner.name} · ${d.copropriete.name}`, 10);
  w.line(`Le ${FR_DATE.format(d.sentAt)}`, 9, { color: MUTED });
  w.y -= 8;
  w.para(`Sauf erreur de notre part, les charges suivantes restent impayées à ce jour, pour un total de ${formatStatementMad(d.amountDueCents)}. Nous vous remercions de bien vouloir régulariser votre situation dans les meilleurs délais, ou de nous contacter si votre paiement est déjà parti.`, 9.5);
  w.y -= 6;
  w.row(REMINDER_COLS, ["Appel", "Lot", "Échéance", "Reste dû (MAD)"], 8, true);
  w.rule(INK);
  for (const l of d.lines) w.row(REMINDER_COLS, [l.callLabel, l.lotNumber, isoToFr(l.dueDate), formatAmount(l.outstandingCents)], 8.5);
  w.rule();
  w.y -= 4;
  w.row([{ w: 390 }, { w: 125, align: "right" }], ["Total dû", formatStatementMad(d.amountDueCents)], 10, true);
  w.y -= 14;
  w.para("Le détail de votre compte (appels, paiements reçus) est consultable dans votre espace copropriétaire. Les délais de relance sont des paramètres de la copropriété à faire valider par un juriste.", 7.5, { color: MUTED });
  footer(w, d.organization, `Relance ${d.copropriete.name}`, at);
  return doc.save({ useObjectStreams: false });
}
