import "server-only";
import type { Metadata } from "next";
import { GUEST_LOCALES, LOCALE_INFO, type GuestLocale } from "@/lib/i18n/locales";
import { localizeHref } from "@/lib/i18n/paths";
import { siteMessages, type SiteMessages } from "@/lib/i18n/site";
import { guestLocale, siteOrigin } from "./guest-locale";

/** Open Graph locales (language_TERRITORY), for link previews. */
const OG_LOCALE: Record<GuestLocale, string> = { fr: "fr_FR", es: "es_ES", en: "en_GB", it: "it_IT", nl: "nl_NL", de: "de_DE", ar: "ar_MA" };

/**
 * The metadata of a PUBLIC page in the address's language, with what lets a search engine index each language
 * version: a canonical address (this language's), one hreflang alternate per language and x-default on the
 * unprefixed address (which the proxy sends to the visitor's language). Absolute addresses, as hreflang requires.
 * `path` is the page's unprefixed path (with its query when the query makes a different page).
 */
export async function publicMetadata(path: string, build: (m: SiteMessages, locale: GuestLocale) => Metadata): Promise<Metadata> {
  const [locale, origin] = await Promise.all([guestLocale(), siteOrigin()]);
  const languages: Record<string, string> = {};
  for (const l of GUEST_LOCALES) languages[LOCALE_INFO[l].hreflang] = origin + localizeHref(path, l);
  languages["x-default"] = origin + path;
  return {
    ...build(siteMessages(locale), locale),
    alternates: { canonical: origin + localizeHref(path, locale), languages },
    openGraph: { locale: OG_LOCALE[locale], alternateLocale: GUEST_LOCALES.filter((l) => l !== locale).map((l) => OG_LOCALE[l]), siteName: "Sigma" },
  };
}

/** The metadata of a PRIVATE guest page (account, favourites, booking request, sign-in): translated, never indexed. */
export async function privateMetadata(build: (m: SiteMessages, locale: GuestLocale) => Metadata): Promise<Metadata> {
  const locale = await guestLocale();
  return { robots: { index: false, follow: false }, ...build(siteMessages(locale), locale) };
}
