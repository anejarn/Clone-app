import { GUEST_LOCALE_COOKIE, GUEST_LOCALE_COOKIE_MAX_AGE, isGuestLocale } from "@/lib/i18n/locales";
import { localizeHref } from "@/lib/i18n/paths";
import { safeRedirectPath } from "@/lib/safe-redirect";

/**
 * GET /langue?l=fr|es|en|it|nl|de|ar&retour=/trips → remembers the visitor's language in a cookie (a year, this site
 * only, not a secret) and goes back to the page (303): the language selector of the private guest pages (account,
 * favourites, booking request, sign-in). A public page goes back to its address in that language. `retour` must be
 * a path of this site.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const l = url.searchParams.get("l");
  const back = safeRedirectPath(url.searchParams.get("retour"), url.origin);
  const target = isGuestLocale(l) ? localizeHref(back, l) : back;
  const headers = new Headers({ Location: target, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
  if (isGuestLocale(l)) headers.append("Set-Cookie", `${GUEST_LOCALE_COOKIE}=${l}; Path=/; Max-Age=${GUEST_LOCALE_COOKIE_MAX_AGE}; SameSite=Lax`);
  return new Response(null, { status: 303, headers });
}
