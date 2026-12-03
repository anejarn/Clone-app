import "server-only";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { GUEST_LOCALE_COOKIE, GUEST_LOCALE_HEADER, isGuestLocale, visitorLocale, type GuestLocale } from "@/lib/i18n/locales";
import { localizeHref } from "@/lib/i18n/paths";

/** The language kept on the signed-in account, if any; never an error (signed out, or the database is away). */
async function accountLocale(h: Headers, hasSession: boolean): Promise<string | undefined> {
  if (!hasSession) return undefined;
  try {
    const { auth } = await import("./auth");
    const session = await auth.api.getSession({ headers: h });
    if (!session) return undefined;
    const { systemDb } = await import("./db");
    return (await systemDb.user.findUnique({ where: { id: session.user.id }, select: { guestLocale: true } }))?.guestLocale ?? undefined;
  } catch {
    return undefined;
  }
}

export interface GuestLanguage {
  locale: GuestLocale;
  /**
   * The address names a language that is not the visitor's own (their remembered choice, else their browser's):
   * links to the private guest pages then carry the prefix too, so the language holds without a cookie.
   */
  sticky: boolean;
}

/**
 * The language of the guest page being rendered, once per request:
 * - a page reached at /{locale}/…: the address's language (proxy.ts passes it in GUEST_LOCALE_HEADER);
 * - a private guest page reached without a prefix (account, favourites, booking request, sign-in): the visitor's
 *   remembered choice (cookie, set only when they choose a language; else the one kept on their account), else their browser's (Accept-Language), else
 *   French.
 * Request-time data: the pages that call it render at request time (no static shell).
 */
export const guestLanguage = cache(async (): Promise<GuestLanguage> => {
  const h = await headers();
  const jar = await cookies();
  // No remembered choice on this device: a signed-in visitor's account may hold one (users.guestLocale).
  const remembered = jar.get(GUEST_LOCALE_COOKIE)?.value ?? (await accountLocale(h, jar.getAll().some((c) => c.name.endsWith("session_token"))));
  const own = visitorLocale({ cookie: remembered, acceptLanguage: h.get("accept-language") });
  const fromAddress = h.get(GUEST_LOCALE_HEADER);
  if (isGuestLocale(fromAddress)) return { locale: fromAddress, sticky: fromAddress !== own };
  return { locale: own, sticky: false };
});

export async function guestLocale(): Promise<GuestLocale> {
  return (await guestLanguage()).locale;
}

/** `href` in the page's language (lib/i18n/paths.ts localizeHref), for redirects and links built on the server. */
export async function guestHref(href: string): Promise<string> {
  const { locale, sticky } = await guestLanguage();
  return localizeHref(href, locale, sticky);
}

/** The public origin of the site's links: BETTER_AUTH_URL (configured), else the request's host. */
export async function siteOrigin(): Promise<string> {
  const configured = process.env.BETTER_AUTH_URL?.replace(/\/+$/, "");
  if (configured) return configured;
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
}
