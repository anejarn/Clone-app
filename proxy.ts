import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { isWellFormedId } from "@/lib/ids";
import { publicHomeExists } from "@/lib/server/catalog";
import { resolveGuideLink } from "@/lib/server/guide/guest";
import { guideNotFoundHtml } from "@/lib/server/guide/not-found-html";
import { publicOrgId } from "@/lib/server/org";
import { clientKey } from "@/lib/server/rate-limit";

/**
 * Runs before the page renders (Node.js runtime):
 * - /admin and /proprietaire (owner portal, Lot 6b): first, optimistic gate: a request without a session cookie is sent to the login page
 *   (HTTP 307). It only looks at the cookie's presence; the real checks (valid session, role, organization, double
 *   authentification) run in every page, action and API handler (lib/server/authz.ts), so a forged or stale cookie
 *   gets no further than here.
 * - /guide/<token>: the guest guide's link is checked here (lib/server/guide/guest.ts: unknown, revoked, cancelled
 *   stay, owner block, expired), so a link that opens nothing gets a real 404 — the page itself streams from a shell
 *   and could only answer 200. Failed lookups count against the client (rate limit). The page checks again.
 * - /logements/<id> and its booking request page: a home that isn't a published home of the public organization
 *   (draft, experience, another organization's, unknown id) gets a real 404, for the same reason. The pages check again.
 */
export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path.startsWith("/guide/")) {
    const token = path.split("/")[2];
    if (await resolveGuideLink(token, new Date(), clientKey(request.headers))) return NextResponse.next();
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
    // Ids are [A-Za-z0-9_-]: anything percent-encoded is malformed, and never decoded.
    const id = path.split("/")[2] ?? "";
    if (isWellFormedId(id) && (await publicHomeExists(await publicOrgId(), id))) return NextResponse.next();
    // No route answers this path: Next.js renders app/not-found.tsx with a 404 status.
    return NextResponse.rewrite(new URL("/_logement-introuvable", request.url));
  }
  // The language switch of the owner portal only sets a cookie: open to all, like the login page.
  if (path === "/proprietaire/langue") return NextResponse.next();
  if (getSessionCookie(request)) return NextResponse.next();
  const login = new URL("/login", request.url);
  login.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(login);
}

// The guide page and its online check-in page (Lot 9a); photos are checked by their route handlers. The public
// listing page and its booking request page (V2-3).
export const config = { matcher: ["/logements/:id", "/logements/:id/reserver", "/admin", "/admin/:path*", "/proprietaire", "/proprietaire/:path*", "/guide/:token", "/guide/:token/enregistrement"] };
