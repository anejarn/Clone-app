import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { GUEST_LOCALE_COOKIE, GUEST_LOCALE_HEADER, LOCALE_INFO, visitorLocale } from "@/lib/i18n/locales";
import { isPrivateGuestPath, isPublicPath, localizeHref, splitLocalePath } from "@/lib/i18n/paths";
import { isWellFormedId } from "@/lib/ids";
import { publicHomeExists } from "@/lib/server/catalog";
import { resolveGuideLink } from "@/lib/server/guide/guest";
import { guideNotFoundHtml } from "@/lib/server/guide/not-found-html";
import { publicNeighbourhoodExists } from "@/lib/server/neighbourhoods";
import { publicOrgId } from "@/lib/server/org";
import { clientKey } from "@/lib/server/rate-limit";

/**
 * Runs before the page renders (Node.js runtime):
 * - Languages (docs/I18N_VOYAGEURS.md): a public page has one address per language, /fr/…, /es/…, /en/…, /it/…,
 *   /nl/…, /de/…, /ar/…. The route folders keep their plain paths: /{locale}/… is rewritten onto them, with the
 *   language in a request header (GUEST_LOCALE_HEADER) that the pages read (lib/server/guest-locale.ts). An
 *   unprefixed public address (old links, x-default) is redirected to the visitor's language: the one they chose
 *   (cookie, set only by the language selector), else Accept-Language, else French. The private guest pages
 *   (account, favourites, booking request, sign-in) answer with or without a prefix and are never indexed.
 *   /{locale}/<anything else> is a 404. No cookie is ever set here.
 * - /admin, /proprietaire (owner portal, Lot 6b), /partenaire (partner portal, V2-2) and /copropriete (copropriétaires, V2-5): first, optimistic gate: a request without a session cookie is sent to the login page
 *   (HTTP 307). It only looks at the cookie's presence; the real checks (valid session, role, organization, double
 *   authentification) run in every page, action and API handler (lib/server/authz.ts), so a forged or stale cookie
 *   gets no further than here.
 * - /guide/<token>: the guest guide's link is checked here (lib/server/guide/guest.ts: unknown, revoked, cancelled
 *   stay, owner block, expired), so a link that opens nothing gets a real 404 — the page itself streams from a shell
 *   and could only answer 200. Failed lookups count against the client (rate limit). The page checks again.
 * - /quartiers/<slug> (V2-3): a neighbourhood without a published home of the public organization gets a real 404.
 * - /logements/<id> and its booking request page: a home that isn't a published home of the public organization
 *   (draft, experience, another organization's, unknown id) gets a real 404, for the same reason. The pages check again.
 */
const NOT_FOUND = "/_logement-introuvable";

/** /quartiers/<slug>: a neighbourhood with a published home of the public organization (V2-3). */
async function publicNeighbourhood(path: string): Promise<boolean> {
  return publicNeighbourhoodExists(await publicOrgId(), path.split("/")[2] ?? "");
}

async function publicHome(path: string): Promise<boolean> {
  // Ids are [A-Za-z0-9_-]: anything percent-encoded is malformed, and never decoded.
  const id = path.split("/")[2] ?? "";
  return isWellFormedId(id) && (await publicHomeExists(await publicOrgId(), id));
}

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;

  // /{locale}/…: a guest page in that language.
  const prefixed = splitLocalePath(path);
  if (prefixed) {
    const { locale, path: inner } = prefixed;
    const headers = new Headers(request.headers);
    headers.set(GUEST_LOCALE_HEADER, locale);
    const isPrivate = isPrivateGuestPath(inner);
    // No route answers NOT_FOUND: Next.js renders app/not-found.tsx (in the address's language) with a 404 status.
    const notFound = () => NextResponse.rewrite(new URL(NOT_FOUND, request.url), { request: { headers } });
    if (!isPublicPath(inner) && !isPrivate) return notFound();
    if (inner.startsWith("/logements/") && !(await publicHome(inner))) return notFound();
    if (inner.startsWith("/quartiers/") && !(await publicNeighbourhood(inner))) return notFound();
    const to = request.nextUrl.clone();
    to.pathname = inner;
    const response = NextResponse.rewrite(to, { request: { headers } });
    response.headers.set("Content-Language", LOCALE_INFO[locale].hreflang);
    if (isPrivate) response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  }
  // A language is only ever named by the address: never by a header the visitor sends.
  const clean = request.headers.has(GUEST_LOCALE_HEADER) ? new Headers(request.headers) : null;
  clean?.delete(GUEST_LOCALE_HEADER);
  const next = () => (clean ? NextResponse.next({ request: { headers: clean } }) : NextResponse.next());

  // An unprefixed public page: to the visitor's language (server actions post to the prefixed address they came from).
  if (isPublicPath(path)) {
    if (path.startsWith("/logements/") && !(await publicHome(path))) return NextResponse.rewrite(new URL(NOT_FOUND, request.url));
    if (path.startsWith("/quartiers/") && !(await publicNeighbourhood(path))) return NextResponse.rewrite(new URL(NOT_FOUND, request.url));
    if (request.method !== "GET" && request.method !== "HEAD") return next();
    const locale = visitorLocale({ cookie: request.cookies.get(GUEST_LOCALE_COOKIE)?.value, acceptLanguage: request.headers.get("accept-language") });
    const to = request.nextUrl.clone();
    to.pathname = localizeHref(path, locale);
    const response = NextResponse.redirect(to, 307);
    response.headers.set("Vary", "Accept-Language, Cookie");
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }

  if (path.startsWith("/guide/")) {
    const token = path.split("/")[2];
    if (await resolveGuideLink(token, new Date(), clientKey(request.headers))) return next();
    return new NextResponse(guideNotFoundHtml(), {
      status: 404,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store, max-age=0",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
        "Referrer-Policy": "no-referrer",
      },
    });
  }
  if (path.startsWith("/logements/")) {
    // The booking request page (/logements/<id>/reserver).
    if (await publicHome(path)) return next();
    return NextResponse.rewrite(new URL(NOT_FOUND, request.url));
  }
  // Private guest pages: nothing to check here.
  if (!path.startsWith("/admin") && !path.startsWith("/proprietaire") && !path.startsWith("/partenaire") && !path.startsWith("/copropriete")) return next();
  // The language switch of the owner and partner portals only sets a cookie: open to all, like the login page.
  if (path === "/proprietaire/langue" || path === "/partenaire/langue" || path === "/copropriete/langue") return next();
  if (getSessionCookie(request)) return next();
  const login = new URL("/login", request.url);
  login.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(login);
}

// Public pages with or without their language prefix; the listing page's booking request; the team space and the
// owner portal; the guide page and its online check-in page (Lot 9a; photos are checked by their route handlers).
// The private guest pages are listed so that a language header sent by a visitor is dropped.
export const config = {
  matcher: [
    "/",
    "/:locale(fr|es|en|it|nl|de|ar)",
    "/:locale(fr|es|en|it|nl|de|ar)/:path*",
    "/homes",
    "/experiences",
    "/services",
    "/aide",
    "/s/:place/homes",
    "/quartiers/:slug",
    "/logements/:id",
    "/logements/:id/reserver",
    "/trips",
    "/wishlists",
    "/login",
    "/admin",
    "/admin/:path*",
    "/proprietaire",
    "/proprietaire/:path*",
    "/partenaire",
    "/partenaire/:path*",
    "/copropriete",
    "/copropriete/:path*",
    "/guide/:token",
    "/guide/:token/enregistrement",
  ],
};
