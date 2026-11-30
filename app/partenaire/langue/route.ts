import { isPartnerLocale, PARTNER_LOCALE_COOKIE } from "@/lib/i18n/partner";

/**
 * GET /partenaire/langue?l=fr|ar|en|es&retour=/partenaire/… → keeps the partner portal's language in a cookie (a year,
 * this site only, not a secret) and goes back to the page (303). Only portal pages are accepted as `retour`.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const l = url.searchParams.get("l");
  const back = url.searchParams.get("retour") ?? "/partenaire";
  const target = /^\/partenaire(\/[A-Za-z0-9/_-]*)?(\?[A-Za-z0-9=&_-]*)?$/.test(back) && !back.includes("//") ? back : "/partenaire";
  const headers = new Headers({ Location: new URL(target, url).toString(), "Cache-Control": "no-store" });
  if (isPartnerLocale(l)) headers.append("Set-Cookie", `${PARTNER_LOCALE_COOKIE}=${l}; Path=/; Max-Age=31536000; SameSite=Lax`);
  return new Response(null, { status: 303, headers });
}
