import { fallbackChain, type GuestLocale } from "../../locales";
import { mergeFallback } from "../index";
import { ar } from "./ar";
import { de } from "./de";
import { en } from "./en";
import { es } from "./es";
import { fr } from "./fr";
import { it } from "./it";
import { nl } from "./nl";

/**
 * The help page's texts (/aide), one module per language, French being the source. They include what the site
 * tells guests about stays and cancellation and about cookies: every translation here is « à faire relire par un
 * traducteur humain avant mise en ligne » (docs/I18N_VOYAGEURS.md), Arabic by a native speaker. Same fallback as
 * the other catalogs: language → English → French.
 */

type Widen<T> = T extends string ? string : { [K in keyof T]: Widen<T[K]> };
export type HelpMessages = Widen<typeof fr>;

export const HELP_CATALOGS: Record<GuestLocale, HelpMessages> = { fr, es, en, it, nl, de, ar };

const merged = new Map<GuestLocale, HelpMessages>();

export function helpMessages(locale: GuestLocale): HelpMessages {
  let m = merged.get(locale);
  if (!m) {
    m = mergeFallback<HelpMessages>(fr, fallbackChain(locale).map((l) => HELP_CATALOGS[l]));
    merged.set(locale, m);
  }
  return m;
}
