import { fallbackChain, GUEST_LOCALES, type GuestLocale } from "../locales";
import type { Plural } from "../format";
import { ar } from "./ar";
import { de } from "./de";
import { en } from "./en";
import { es } from "./es";
import { fr } from "./fr";
import { it } from "./it";
import { nl } from "./nl";

/**
 * The site's message catalogs for guests, one typed module per language (lib/i18n/site/<locale>.ts), French being
 * the source. The type makes a missing key a compile error in the complete catalogs; at run time a key missing (or
 * left empty) in a language is read from English, then from French (mergeFallback): a page is never shown with a
 * hole. tests/unit/site-i18n.test.ts checks both. Help and booking-conditions texts are in lib/i18n/site/help/.
 */

type Widen<T> = T extends string ? string : T extends { one: string; other: string } ? Plural : { [K in keyof T]: Widen<T[K]> };
export type SiteMessages = Widen<typeof fr>;
/** The part given to the browser (components/i18n/SiteI18n.tsx). */
export type SiteUi = SiteMessages["ui"];
/** What a language's file may leave out: anything (the fallback fills it). */
export type PartialMessages<T> = T extends string ? string : T extends Plural ? Plural : { [K in keyof T]?: PartialMessages<T[K]> };

const isPlural = (v: unknown): v is Plural => typeof v === "object" && v !== null && typeof (v as Plural).one === "string" && typeof (v as Plural).other === "string";

/**
 * `source`'s shape filled from `layers`, first hit wins: a non-blank string, or a whole plural object (plural forms
 * are never mixed between languages). Pure.
 */
export function mergeFallback<T>(source: T, layers: readonly unknown[]): T {
  if (typeof source === "string") {
    for (const l of layers) if (typeof l === "string" && l.trim()) return l as T;
    return source;
  }
  if (isPlural(source)) {
    for (const l of layers) if (isPlural(l)) return l as T;
    return source;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(source as Record<string, unknown>)) {
    out[k] = mergeFallback(v, layers.map((l) => (l && typeof l === "object" ? (l as Record<string, unknown>)[k] : undefined)));
  }
  return out as T;
}

/** The catalogs as written, before fallback (for the tests and the proofreading lists). */
export const SITE_CATALOGS: Record<GuestLocale, PartialMessages<SiteMessages>> = { fr, es, en, it, nl, de, ar };

const merged = new Map<GuestLocale, SiteMessages>();

/** The site's texts in `locale`, every key present (language → English → French). */
export function siteMessages(locale: GuestLocale): SiteMessages {
  let m = merged.get(locale);
  if (!m) {
    m = mergeFallback<SiteMessages>(fr, fallbackChain(GUEST_LOCALES.includes(locale) ? locale : "fr").map((l) => SITE_CATALOGS[l]));
    merged.set(locale, m);
  }
  return m;
}

export { fill, plural } from "../format";
