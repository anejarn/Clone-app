import { GUEST_LOCALE_COOKIE, GUEST_LOCALE_COOKIE_MAX_AGE, isGuestLocale } from "@/lib/i18n/locales";
import { localizeHref } from "@/lib/i18n/paths";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { auth } from "@/lib/server/auth";
import { systemDb } from "@/lib/server/db";

/**
 * GET /langue?l=fr|es|en|it|nl|de|ar&retour=/trips → remembers the visitor's language in a cookie (a year, this site
 * only, not a secret) and goes back to the page (303): the language selector of the private guest pages (account,
 * favourites, booking request, sign-in). A public page goes back to its address in that language. `retour` must be
 * a path of this site. A signed-in visitor's choice is also kept on their account (users.guestLocale): their next
 * device opens in it, and their next direct booking takes it.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const l = url.searchParams.get("l");
  const back = safeRedirectPath(url.searchParams.get("retour"), url.origin);
  const target = isGuestLocale(l) ? localizeHref(back, l) : back;
  const headers = new Headers({ Location: target, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
  if (isGuestLocale(l)) headers.append("Set-Cookie", `${GUEST_LOCALE_COOKIE}=${l}; Path=/; Max-Age=${GUEST_LOCALE_COOKIE_MAX_AGE}; SameSite=Lax`);
  if (isGuestLocale(l)) {
    // Best effort: the cookie is the answer to this request; the account is for the next device.
    try {
      const session = await auth.api.getSession({ headers: request.headers });
      if (session) await systemDb.user.update({ where: { id: session.user.id }, data: { guestLocale: l } });
    } catch {
      // Signed out, or the database is away: the cookie still holds the choice.
    }
  }
  return new Response(null, { status: 303, headers });
}
