import { ar } from "./ar";
import { en } from "./en";
import { es } from "./es";
import { fr } from "./fr";

/**
 * The languages of the V2 documents sent outside the team (V2 completion): the e-mails to partners and
 * copropriétaires, and the PDFs (partner statement, convocation, procès-verbal, reminder letter, resident report) —
 * French, Arabic, English, Spanish, the portals' four. The recipient's language is the one their account last chose
 * in its portal (users.portalLocale), else the one the team typed for a copropriétaire (copro_owners.locale), else the
 * request's (resident_requests.locale), else French. E-mails to the team stay French.
 *
 * PDFs: French, English and Spanish are drawn with pdf-lib's standard fonts; Arabic with an embedded Arabic font,
 * the page laid out right to left (lib/pdf/fonts.ts, lib/pdf/bidi.ts). Amounts stay « 1 234,50 MAD » and dates
 * JJ/MM/AAAA in every language (the project's formats).
 */

export const DOC_LOCALES = ["fr", "ar", "en", "es"] as const;
export type DocLocale = (typeof DOC_LOCALES)[number];

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };
export type DocMessages = Widen<typeof fr>;

const CATALOGS: Record<DocLocale, DocMessages> = { fr, ar, en, es };

export function isDocLocale(v: unknown): v is DocLocale {
  return typeof v === "string" && (DOC_LOCALES as readonly string[]).includes(v);
}

/** The first valid language of the candidates (an account's portal language, a typed one…), else French. */
export function docLocale(...candidates: unknown[]): DocLocale {
  for (const c of candidates) if (isDocLocale(c)) return c;
  return "fr";
}

/** The language a PDF is printed in for a recipient: theirs (Arabic PDFs were French until an Arabic font was embedded). */
export function pdfLocale(locale: DocLocale): DocLocale {
  return isDocLocale(locale) ? locale : "fr";
}

export function docMessages(locale: DocLocale): DocMessages {
  return CATALOGS[locale] ?? CATALOGS.fr;
}

/** The PDF labels for a recipient's language. */
export function pdfMessages(locale: DocLocale): DocMessages["pdf"] {
  return CATALOGS[pdfLocale(locale)].pdf;
}

// Arabic: Morocco's month names (« أكتوبر »), Latin digits like the rest of the document.
const BCP47: Record<DocLocale, string> = { fr: "fr-FR", ar: "ar-MA-u-nu-latn", en: "en-GB", es: "es-ES" };
export const pdfLanguageTag = (locale: DocLocale) => (pdfLocale(locale) === "ar" ? "ar-MA" : BCP47[pdfLocale(locale)]);

/** « octobre 2026 », « October 2026 », « octubre de 2026 » (a PDF's month). */
export function pdfMonthLabel(month: string, locale: DocLocale): string {
  return new Intl.DateTimeFormat(BCP47[pdfLocale(locale)], { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
}

/** Basis points as a percentage in a PDF: 6667 → « 66,67 % » (fr, es) or « 66.67% » (en). */
export function pdfPercent(bps: number, locale: DocLocale): string {
  const s = (bps / 100).toFixed(2).replace(/\.?0+$/, "");
  return pdfLocale(locale) === "en" ? `${s}%` : `${s.replace(".", ",")} %`;
}

export { fill } from "../messages";
