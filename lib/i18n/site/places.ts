import type { GuestLocale } from "../locales";
import { siteMessages, type SiteMessages } from "./index";

/**
 * A neighbourhood's name and tagline in the visitor's language. The places are rows of the database, typed in French;
 * the ones the site knows (lib/neighbourhoods.ts) have their translations in the catalogs (`pages.neighbourhoods`, by
 * slug). A place without one keeps its own name and tagline. Pure.
 */

type Known = keyof SiteMessages["pages"]["neighbourhoods"];

function known(slug: string, locale: GuestLocale): { name: string; tagline: string } | undefined {
  const all = siteMessages(locale).pages.neighbourhoods;
  return Object.hasOwn(all, slug) ? all[slug as Known] : undefined;
}

export function placeName(place: { slug: string; name: string }, locale: GuestLocale): string {
  return locale === "fr" ? place.name : (known(place.slug, locale)?.name ?? place.name);
}

export function placeTagline(place: { slug: string; tagline: string }, locale: GuestLocale): string {
  return locale === "fr" ? place.tagline : (known(place.slug, locale)?.tagline ?? place.tagline);
}

/** A place as the public site shows it, in `locale`. */
export function localizePlace<T extends { slug: string; name: string; tagline: string }>(place: T, locale: GuestLocale): T {
  return locale === "fr" ? place : { ...place, name: placeName(place, locale), tagline: placeTagline(place, locale) };
}

/**
 * The slugs of the known places whose name in `locale` matches a query: `raw` is the query lower-cased (for scripts
 * slugify() empties, like Arabic), `slug` its slugified form.
 */
export function matchingPlaceSlugs(raw: string, slug: string, locale: GuestLocale): string[] {
  const all = siteMessages(locale).pages.neighbourhoods as Record<string, { name: string }>;
  const fold = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase();
  const needle = fold(raw);
  return Object.entries(all)
    .filter(([, v]) => {
      const name = fold(v.name);
      return name.includes(needle) || (!!slug && name.replace(/[^a-z0-9]+/g, "-").includes(slug));
    })
    .map(([k]) => k);
}
