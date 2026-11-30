import { negotiateOwnerLocale, OWNER_LOCALE_INFO, OWNER_LOCALES, type OwnerLocale } from "../owner";
import { ar } from "./ar";
import { en } from "./en";
import { es } from "./es";
import { fr } from "./fr";

/**
 * The partner portal's languages (V2-2, /partenaire): French, Arabic (right to left), English and Spanish — the owner
 * portal's four, with the same negotiation (cookie, else Accept-Language, else French) and formatting helpers
 * (lib/i18n/bidi.ts). Typed catalogs, server-side only. The choice is kept in PARTNER_LOCALE_COOKIE, set by
 * /partenaire/langue.
 */

export const PARTNER_LOCALES = OWNER_LOCALES;
export type PartnerLocale = OwnerLocale;
export const PARTNER_LOCALE_INFO = OWNER_LOCALE_INFO;
export const PARTNER_LOCALE_COOKIE = "sigma_partner_lang";

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };
export type PartnerMessages = Widen<typeof fr>;

const CATALOGS: Record<PartnerLocale, PartnerMessages> = { fr, ar, en, es };

export function isPartnerLocale(v: unknown): v is PartnerLocale {
  return typeof v === "string" && (PARTNER_LOCALES as readonly string[]).includes(v);
}

export function partnerMessages(locale: PartnerLocale): PartnerMessages {
  return CATALOGS[locale] ?? CATALOGS.fr;
}

export function negotiatePartnerLocale(opts: { cookie?: string | null; acceptLanguage?: string | null }): PartnerLocale {
  return negotiateOwnerLocale(opts);
}

export { fill } from "../messages";
