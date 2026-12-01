import { negotiateOwnerLocale, OWNER_LOCALE_INFO, OWNER_LOCALES, type OwnerLocale } from "../owner";
import { ar } from "./ar";
import { en } from "./en";
import { es } from "./es";
import { fr } from "./fr";

/**
 * The copropriétaires' portal languages (V2-5, /copropriete): French, Arabic (right to left), English and Spanish —
 * the owner portal's four, with the same negotiation (cookie, else Accept-Language, else French) and formatting helpers
 * (lib/i18n/bidi.ts). Typed catalogs, server-side only. The choice is kept in COOWNER_LOCALE_COOKIE, set by
 * /copropriete/langue. Free text typed by people (ticket titles, resolutions) is never translated.
 */

export const COOWNER_LOCALES = OWNER_LOCALES;
export type CoownerLocale = OwnerLocale;
export const COOWNER_LOCALE_INFO = OWNER_LOCALE_INFO;
export const COOWNER_LOCALE_COOKIE = "sigma_coowner_lang";

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };
export type CoownerMessages = Widen<typeof fr>;

const CATALOGS: Record<CoownerLocale, CoownerMessages> = { fr, ar, en, es };

export function isCoownerLocale(v: unknown): v is CoownerLocale {
  return typeof v === "string" && (COOWNER_LOCALES as readonly string[]).includes(v);
}

export function coownerMessages(locale: CoownerLocale): CoownerMessages {
  return CATALOGS[locale] ?? CATALOGS.fr;
}

export function negotiateCoownerLocale(opts: { cookie?: string | null; acceptLanguage?: string | null }): CoownerLocale {
  return negotiateOwnerLocale(opts);
}

/** Basis points as a percentage in the portal's language: 6667 → « 66,67 % » (fr, es, ar) or « 66.67% » (en). */
export function percentText(bps: number, locale: CoownerLocale): string {
  const s = (bps / 100).toFixed(2).replace(/\.?0+$/, "");
  return locale === "en" ? `${s}%` : `${s.replace(".", ",")} %`;
}

export { fill } from "../messages";

/** « 15/01/2027 18:30 » (Marrakech time, Latin digits), isolated left to right in Arabic. */
export function coownerDateTime(d: Date, locale: CoownerLocale): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Casablanca", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((p) => [p.type, p.value]));
  const s = `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
  return COOWNER_LOCALE_INFO[locale].dir === "rtl" ? `⁦${s}⁩` : s;
}
