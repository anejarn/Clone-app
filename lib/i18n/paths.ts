import { GUEST_LOCALES, LOCALE_INFO, isGuestLocale, type GuestLocale } from "./locales";

/**
 * One address per language for the PUBLIC pages: /fr/…, /es/…, /en/…, /it/…, /nl/…, /de/…, /ar/…. The route folders
 * keep their plain paths (app/logements/[id], app/aide…): proxy.ts maps /{locale}/… onto them and tells the page its
 * language, and sends an unprefixed public address to the visitor's language.
 *
 * The private guest pages (account, favourites, booking request, sign-in) are not indexed and need no prefix: they
 * follow the visitor's language (their remembered choice, else their browser's). They accept one all the same
 * (/es/trips), and a page links to them that way when its language is not the visitor's own (someone with a French
 * browser reading /es/…), so the language never flips in the middle of a booking and no cookie is needed for it.
 * Team space, owner portal and per-booking guide links are never prefixed.
 * Pure: shared by the proxy, the pages, the client components and the tests.
 */

/** "/es/logements/abc" → { locale: "es", path: "/logements/abc" }; "/es" → { locale: "es", path: "/" }; else null. */
export function splitLocalePath(pathname: string): { locale: GuestLocale; path: string } | null {
  const m = /^\/([a-z]{2})(\/.*)?$/.exec(pathname);
  if (!m || !isGuestLocale(m[1])) return null;
  return { locale: m[1], path: m[2] && m[2] !== "/" ? m[2] : "/" };
}

/** Whether an unprefixed path is a public page, indexed in every language. */
export function isPublicPath(path: string): boolean {
  return (
    path === "/" ||
    path === "/homes" ||
    path === "/experiences" ||
    path === "/services" ||
    path === "/aide" ||
    /^\/logements\/[^/]+$/.test(path) ||
    /^\/quartiers\/[^/]+$/.test(path) ||
    /^\/s\/[^/]+\/homes$/.test(path)
  );
}

/** Whether an unprefixed path is a private guest page: translated, never indexed, prefix optional. */
export function isPrivateGuestPath(path: string): boolean {
  return path === "/trips" || path === "/wishlists" || path === "/login" || /^\/logements\/[^/]+\/reserver$/.test(path);
}

/**
 * `href` (an internal address: path, query and fragment) in `locale`: prefixed when it is a public page — and, with
 * `sticky`, when it is a private guest page —, unchanged otherwise (team space, API, files, external links). An
 * already prefixed address changes language.
 */
export function localizeHref(href: string, locale: GuestLocale, sticky = false): string {
  if (!href.startsWith("/") || href.startsWith("//")) return href;
  const cut = href.search(/[?#]/);
  const pathname = cut < 0 ? href : href.slice(0, cut);
  const rest = cut < 0 ? "" : href.slice(cut);
  const path = splitLocalePath(pathname)?.path ?? pathname;
  if (!isPublicPath(path) && !(sticky && isPrivateGuestPath(path))) return path + rest;
  return `/${locale}${path === "/" ? "" : path}${rest}`;
}

/** The unprefixed path of a public address ("/es/homes" → "/homes"); the path itself when it has no prefix. */
export function unlocalizedPath(pathname: string): string {
  return splitLocalePath(pathname)?.path ?? pathname;
}

/**
 * The hreflang alternates of a public page: one address per language, and x-default on the unprefixed address
 * (which the proxy sends to the visitor's language). `path` is unprefixed, with its query when the query makes a
 * different page.
 */
export function languageAlternates(path: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of GUEST_LOCALES) out[LOCALE_INFO[l].hreflang] = localizeHref(path, l);
  out["x-default"] = path;
  return out;
}
