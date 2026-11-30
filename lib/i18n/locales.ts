/**
 * Guest-facing languages: the public site, the booking tunnel, the guest account, the welcome guide, the online
 * check-in and the guest messages. Seven languages: French (default and source), Spanish, English, Italian, Dutch,
 * German and Arabic (right to left). The next ones planned in CLAUDE.md (simplified Chinese, Korean, Japanese) are
 * added by giving them catalogs in lib/i18n/messages/ and lib/i18n/site/ and an entry below.
 * Pure: used by the proxy, server pages, client components, the back-office and the tests.
 */

export const GUEST_LOCALES = ["fr", "es", "en", "it", "nl", "de", "ar"] as const;
export type GuestLocale = (typeof GUEST_LOCALES)[number];
export const DEFAULT_GUEST_LOCALE: GuestLocale = "fr";

export interface LocaleInfo {
  /** The language's own name, for the switcher. */
  nativeName: string;
  /** Its name in French, for the back-office. */
  frenchName: string;
  dir: "ltr" | "rtl";
  /** The BCP 47 tag given to Intl (dates, numbers, plural rules). */
  intl: string;
  /** The tag written in hreflang and Content-Language. */
  hreflang: string;
}

export const LOCALE_INFO: Record<GuestLocale, LocaleInfo> = {
  fr: { nativeName: "Français", frenchName: "Français", dir: "ltr", intl: "fr-FR", hreflang: "fr" },
  es: { nativeName: "Español", frenchName: "Espagnol", dir: "ltr", intl: "es-ES", hreflang: "es" },
  en: { nativeName: "English", frenchName: "Anglais", dir: "ltr", intl: "en-GB", hreflang: "en" },
  it: { nativeName: "Italiano", frenchName: "Italien", dir: "ltr", intl: "it-IT", hreflang: "it" },
  nl: { nativeName: "Nederlands", frenchName: "Néerlandais", dir: "ltr", intl: "nl-NL", hreflang: "nl" },
  de: { nativeName: "Deutsch", frenchName: "Allemand", dir: "ltr", intl: "de-DE", hreflang: "de" },
  ar: { nativeName: "العربية", frenchName: "Arabe", dir: "rtl", intl: "ar-MA", hreflang: "ar" },
};

/**
 * Where a text missing in `locale` is looked for: the language itself, then English, then French (the source, always
 * complete). Used by the message catalogs and by the texts the team types in several languages.
 */
export function fallbackChain(locale: GuestLocale): GuestLocale[] {
  return [...new Set<GuestLocale>([locale, "en", DEFAULT_GUEST_LOCALE])];
}

/** The cookie that remembers a visitor's language choice (set by the proxy and the language selector; one year). */
export const GUEST_LOCALE_COOKIE = "sigma_lang";
export const GUEST_LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
/** The request header by which the proxy tells the pages which language the address asked for (/es/… → "es"). */
export const GUEST_LOCALE_HEADER = "x-sigma-locale";

/** Languages in which the team answers guests (footer, help, guide): a fact about the team, not about the site. */
export const HUMAN_SUPPORT_LOCALES: readonly GuestLocale[] = ["fr", "en", "es", "ar"];

/** Languages whose script runs right to left: the pages set dir="rtl" for them (Arabic). */
export const RTL_LANGUAGES = new Set(["ar", "fa", "he", "ur"]);

export function isGuestLocale(v: unknown): v is GuestLocale {
  return typeof v === "string" && (GUEST_LOCALES as readonly string[]).includes(v);
}

export function localeDir(locale: string): "ltr" | "rtl" {
  return RTL_LANGUAGES.has(locale.split("-")[0].toLowerCase()) ? "rtl" : "ltr";
}

/** "es-ES" → "es", "EN" → "en", "zh-Hans-CN" → "zh"; null when not a language tag. */
function baseLanguage(tag: string): string | null {
  const m = /^([a-zA-Z]{2,3})(?:[-_][a-zA-Z0-9]{1,8})*$/.exec(tag.trim());
  return m ? m[1].toLowerCase() : null;
}

/** The supported locale a tag means, if any ("es-MX" → "es"). */
export function matchLocale(tag: string | null | undefined): GuestLocale | null {
  if (!tag) return null;
  const base = baseLanguage(tag);
  return base && isGuestLocale(base) ? base : null;
}

/**
 * An Accept-Language header as language tags by preference (q descending, then order); q=0 and malformed entries
 * are dropped. At most 20 entries are read.
 */
export function parseAcceptLanguage(header: string | null | undefined): string[] {
  if (!header) return [];
  const entries: { tag: string; q: number; i: number }[] = [];
  for (const [i, part] of header.split(",").slice(0, 20).entries()) {
    const [tagPart, ...params] = part.trim().split(";");
    const tag = tagPart.trim();
    if (!tag || (tag !== "*" && !baseLanguage(tag))) continue;
    let q = 1;
    for (const p of params) {
      if (!/^\s*q\s*=/.test(p)) continue;
      const m = /^\s*q\s*=\s*([0-9.]+)\s*$/.exec(p);
      q = m ? Number(m[1]) : NaN;
    }
    if (!Number.isFinite(q) || q <= 0 || q > 1) continue;
    entries.push({ tag, q, i });
  }
  return entries.sort((a, b) => b.q - a.q || a.i - b.i).map((e) => e.tag);
}

/** The first supported language of an Accept-Language header, if any. */
export function acceptedLocale(acceptLanguage: string | null | undefined): GuestLocale | null {
  for (const tag of parseAcceptLanguage(acceptLanguage)) {
    const m = matchLocale(tag);
    if (m) return m;
  }
  return null;
}

/** A visitor's language on the site: their remembered choice (cookie), else their browser's, else French. */
export function visitorLocale(opts: { cookie?: string | null; acceptLanguage?: string | null }): GuestLocale {
  return (isGuestLocale(opts.cookie) ? opts.cookie : null) ?? acceptedLocale(opts.acceptLanguage) ?? DEFAULT_GUEST_LOCALE;
}

/**
 * The guide's language: `?lang=` when supported, else the booking's guest language, else the browser's
 * (Accept-Language), else French.
 */
export function negotiateLocale(opts: { query?: string | string[] | null; preferred?: string | null; acceptLanguage?: string | null }): GuestLocale {
  const query = Array.isArray(opts.query) ? opts.query[0] : opts.query;
  const fromQuery = matchLocale(query);
  if (fromQuery) return fromQuery;
  const fromBooking = matchLocale(opts.preferred);
  if (fromBooking) return fromBooking;
  for (const tag of parseAcceptLanguage(opts.acceptLanguage)) {
    const m = matchLocale(tag);
    if (m) return m;
  }
  return DEFAULT_GUEST_LOCALE;
}
