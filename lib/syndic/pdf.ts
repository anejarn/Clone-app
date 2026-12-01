import { PDFDocument, StandardFonts } from "pdf-lib";
import { BRAND, FR_DATE, formatAmount, formatStatementMad, INK, isoToFr, M, MUTED, pdfSafe, W, Writer, type Col } from "../finance/statement-pdf";
import { fill, pdfLanguageTag, pdfMessages, pdfPercent, type DocLocale } from "../i18n/documents";
import { bpsText, type Majority, type TallyResult } from "./votes";

/**
 * The syndic's PDFs (V2-5), drawn with the statements' writer (lib/finance/statement-pdf.ts: A4, Helvetica,
 * « 1 234,50 MAD », JJ/MM/AAAA): the convocation to an assemblée générale, its procès-verbal (results computed on the
 * server and frozen at closing, proxies listed), a reminder letter (relance). In the recipient's language — French,
 * English or Spanish; Arabic falls back to French (lib/i18n/documents: the standard fonts can't print Arabic). Pure:
 * the same data gives the same pages. The wording is a working draft: the legal mentions of a convocation and a PV are
 * to be validated by a lawyer (docs/SYNDIC.md).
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

export function majorityText(m: Majority, thresholdBps: number | null, headcountBps: number | null, locale: DocLocale = "fr"): string {
  const t = pdfMessages(locale).syndic.majority;
  const pct = (v: number) => (locale === "fr" || locale === "ar" ? bpsText(v) : pdfPercent(v, locale));
  if (m === "ABSOLUTE" && thresholdBps) return fill(t.absoluteOf, { label: t[m], value: pct(thresholdBps) });
  if (m === "QUALIFIED" && thresholdBps) return fill(t.qualifiedOf, { label: t[m], value: pct(thresholdBps) });
  if (m === "DOUBLE" && thresholdBps && headcountBps) return fill(t.doubleOf, { label: t[m], value: pct(thresholdBps), headcount: pct(headcountBps) });
  return t[m];
}

const MARRAKECH_TIME = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Casablanca", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
/** « 15/01/2027 à 18:30 » (Marrakech time), the « à » in the document's language. */
export const dateTimeFr = (d: Date, at = " à ") => MARRAKECH_TIME.format(d).replace(" ", at).replace(",", "");

async function start(title: string, author: string, at: Date, locale: DocLocale) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setAuthor(author);
  doc.setCreator("Sigma");
  doc.setProducer("Sigma (pdf-lib)");
  doc.setLanguage(pdfLanguageTag(locale));
  doc.setCreationDate(at);
  doc.setModificationDate(at);
  const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  return { doc, w };
}

function header(w: Writer, org: OrgHeader, copro: string, locale: DocLocale) {
  const t = pdfMessages(locale);
  const name = org.legalName || org.name;
  w.y -= 4;
  w.text(name, M, 14, { bold: true, color: BRAND, w: W });
  for (const l of [fill(t.syndic.header, { copro }), org.legalAddress, org.ice && fill(t.ice, { ice: org.ice })].filter(Boolean) as string[]) {
    w.y -= 11;
    w.text(l, M, 8, { color: MUTED, w: W });
  }
  w.y -= 26;
}

function footer(w: Writer, org: OrgHeader, label: string, at: Date, locale: DocLocale) {
  const t = pdfMessages(locale);
  const name = org.legalName || org.name;
  w.pages.forEach((p, i) => {
    const foot = pdfSafe(w.font, fill(t.footer, { org: name, label, date: FR_DATE.format(at), page: i + 1, pages: w.pages.length }));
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
  /** The copropriété's limit of proxies per holder (printed with the proxy mention; « à faire valider »). */
  maxProxiesPerHolder?: number | null;
}

/** The convocation: date, place or visio link, vote window, proxies, agenda (each resolution's key and majority), documents. */
export async function renderConvocationPdf(d: AssemblyPdfInput, at: Date, locale: DocLocale = "fr"): Promise<Uint8Array> {
  const p = pdfMessages(locale);
  const t = p.syndic.convocation;
  const pct = (v: number) => (locale === "fr" || locale === "ar" ? bpsText(v) : pdfPercent(v, locale));
  const dt = (x: Date) => dateTimeFr(x, p.at);
  const { doc, w } = await start(fill(t.docTitle, { title: d.assembly.title }), d.organization.legalName || d.organization.name, at, locale);
  header(w, d.organization, d.copropriete.name, locale);
  w.text(d.assembly.kind === "EXTRAORDINARY" ? t.extraordinary : t.ordinary, M, 16, { bold: true, w: W });
  w.y -= 6;
  w.line(d.assembly.title, 11, { bold: true });
  w.line(`${d.copropriete.name}${d.copropriete.address ? ` - ${d.copropriete.address}` : ""}${d.copropriete.city ? `, ${d.copropriete.city}` : ""}`, 9, { color: MUTED });
  if (d.addressee) {
    w.y -= 6;
    const lots = d.addressee.lots.length ? fill(d.addressee.lots.length > 1 ? t.addresseeLots : t.addresseeLot, { lots: d.addressee.lots.join(", ") }) : "";
    w.line(`${fill(t.addressee, { name: d.addressee.name })}${lots}`, 9.5);
  }
  w.y -= 8;
  w.line(fill(t.dateTime, { date: dt(d.assembly.scheduledAt) }), 10);
  if (d.assembly.place) w.line(fill(t.place, { place: d.assembly.place }), 10);
  if (d.assembly.visioUrl) w.line(fill(t.visio, { url: d.assembly.visioUrl }), 10);
  if (d.assembly.voteOpensAt && d.assembly.voteClosesAt) {
    w.para(fill(t.vote, { from: dt(d.assembly.voteOpensAt), to: dt(d.assembly.voteClosesAt) }), 9.5);
    if (d.maxProxiesPerHolder) w.para(fill(t.proxy, { max: d.maxProxiesPerHolder }), 9.5);
  }
  w.para(fill(t.quorum, { quorum: pct(d.assembly.quorumBps) }), 9, { color: MUTED });
  w.y -= 10;
  w.line(t.agenda, 12, { bold: true });
  for (const r of d.resolutions) {
    w.y -= 4;
    w.para(`${r.position}. ${r.title}`, 10, { bold: true });
    if (r.description) w.para(r.description, 9);
    w.para(fill(t.keyLine, { key: r.keyName, majority: majorityText(r.majority, r.thresholdBps, r.headcountBps, locale) }), 8.5, { color: MUTED });
  }
  if (d.documents.length) {
    w.y -= 10;
    w.line(t.documents, 11, { bold: true });
    for (const x of d.documents) w.line(`- ${x}`, 9);
  }
  w.y -= 14;
  w.para(t.legal, 7.5, { color: MUTED });
  footer(w, d.organization, fill(t.footer, { copro: d.copropriete.name }), at, locale);
  return doc.save({ useObjectStreams: false });
}

export interface MinutesPdfInput extends AssemblyPdfInput {
  closedAt: Date;
  results: (TallyResult & { position: number })[];
  lotsTotal: number;
  /** The proxies (pouvoirs) of the assembly not revoked: lot, who gave it, who held it, whether the holder voted. */
  proxies?: { lot: string; giver: string; holder: string; voted: boolean }[];
}

const RESULT_COLS: Col[] = [{ w: 205 }, { w: 62, align: "right" }, { w: 62, align: "right" }, { w: 62, align: "right" }, { w: 55, align: "right" }, { w: 69 }];

/** The procès-verbal: each resolution's votes in tantièmes, quorum, majority and result, as frozen at closing; the proxies. */
export async function renderMinutesPdf(d: MinutesPdfInput, at: Date, locale: DocLocale = "fr"): Promise<Uint8Array> {
  const p = pdfMessages(locale);
  const t = p.syndic.minutes;
  const pct = (v: number) => (locale === "fr" || locale === "ar" ? bpsText(v) : pdfPercent(v, locale));
  const dt = (x: Date) => dateTimeFr(x, p.at);
  const { doc, w } = await start(fill(t.docTitle, { title: d.assembly.title }), d.organization.legalName || d.organization.name, at, locale);
  header(w, d.organization, d.copropriete.name, locale);
  w.text(t.heading, M, 16, { bold: true, w: W });
  w.y -= 6;
  w.line(d.assembly.title, 11, { bold: true });
  w.line(`${fill(t.sub, { copro: d.copropriete.name, date: dt(d.assembly.scheduledAt) })}${d.assembly.place ? ` · ${d.assembly.place}` : ""}`, 9, { color: MUTED });
  const end = d.assembly.voteClosesAt && d.assembly.voteClosesAt < d.closedAt ? d.assembly.voteClosesAt : d.closedAt;
  if (d.assembly.voteOpensAt) w.para(fill(t.voteWindow, { from: dt(d.assembly.voteOpensAt), to: dt(end), closed: dt(d.closedAt) }), 9);
  w.line(fill(t.quorum, { quorum: pct(d.assembly.quorumBps), lots: d.lotsTotal }), 9);
  w.y -= 8;
  w.row(RESULT_COLS, [t.colResolution, t.colFor, t.colAgainst, t.colAbstain, t.colQuorum, t.colResult], 8, true);
  w.rule(INK);
  for (const r of d.results) {
    const res = d.resolutions.find((x) => x.position === r.position);
    w.row(RESULT_COLS, [`${r.position}. ${res?.title ?? ""}`, String(r.forWeight), String(r.againstWeight), String(r.abstainWeight), r.quorumReached ? t.reached : t.notReached, t.reason[r.reason]], 8);
  }
  w.rule();
  for (const r of d.results) {
    const res = d.resolutions.find((x) => x.position === r.position)!;
    w.y -= 8;
    w.para(`${r.position}. ${res.title}`, 10, { bold: true });
    w.para(fill(t.ruleLine, { majority: majorityText(r.majority, r.thresholdBps, r.headcountBps, locale), key: res.keyName, total: r.totalWeight }), 8.5, { color: MUTED });
    const tallyText = fill(r.lotsVoted > 1 ? t.tallyMany : t.tallyOne, { for: r.forWeight, against: r.againstWeight, abstain: r.abstainWeight, lots: r.lotsVoted, voted: r.votedWeight, total: r.totalWeight });
    // Results frozen before proxies existed carry no proxy count.
    const proxyText = r.proxyLots ? fill(t.byProxy, { lots: r.proxyLots, weight: r.proxyWeight }) : "";
    const headcountText = r.majority === "DOUBLE" ? fill(t.headcount, { for: r.forOwners, total: r.totalOwners }) : "";
    w.para(`${tallyText}${proxyText}${headcountText}${fill(t.result, { result: t.reason[r.reason] })}`, 9);
  }
  if (d.proxies?.length) {
    w.y -= 10;
    w.line(t.proxies, 12, { bold: true });
    for (const x of d.proxies) w.para(`${fill(t.proxyLine, { lot: x.lot, giver: x.giver, holder: x.holder })}${x.voted ? "" : t.proxyUnused}`, 9);
  }
  w.y -= 14;
  w.para(t.legal, 7.5, { color: MUTED });
  footer(w, d.organization, fill(t.footer, { copro: d.copropriete.name }), at, locale);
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
export async function renderReminderPdf(d: ReminderPdfInput, at: Date, locale: DocLocale = "fr"): Promise<Uint8Array> {
  const t = pdfMessages(locale).syndic.reminder;
  const { doc, w } = await start(fill(t.docTitle, { name: d.owner.name }), d.organization.legalName || d.organization.name, at, locale);
  header(w, d.organization, d.copropriete.name, locale);
  w.text(fill(t.heading, { level: d.level }), M, 15, { bold: true, w: W });
  w.y -= 6;
  w.line(fill(t.to, { name: d.owner.name, copro: d.copropriete.name }), 10);
  w.line(fill(t.date, { date: FR_DATE.format(d.sentAt) }), 9, { color: MUTED });
  w.y -= 8;
  w.para(fill(t.body, { amount: formatStatementMad(d.amountDueCents) }), 9.5);
  w.y -= 6;
  w.row(REMINDER_COLS, [t.colCall, t.colLot, t.colDue, t.colOutstanding], 8, true);
  w.rule(INK);
  for (const l of d.lines) w.row(REMINDER_COLS, [l.callLabel, l.lotNumber, isoToFr(l.dueDate), formatAmount(l.outstandingCents)], 8.5);
  w.rule();
  w.y -= 4;
  w.row([{ w: 390 }, { w: 125, align: "right" }], [t.total, formatStatementMad(d.amountDueCents)], 10, true);
  w.y -= 14;
  w.para(t.legal, 7.5, { color: MUTED });
  footer(w, d.organization, fill(t.footer, { copro: d.copropriete.name }), at, locale);
  return doc.save({ useObjectStreams: false });
}
