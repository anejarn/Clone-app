import "server-only";
import { cookies, headers } from "next/headers";
import { negotiatePartnerLocale, PARTNER_LOCALE_COOKIE, partnerMessages, type PartnerLocale, type PartnerMessages } from "@/lib/i18n/partner";
import { requirePartnerPage, type PartnerAuthorized, type PartnerViewer } from "../authz";
import { db } from "../db";

export interface PartnerContext {
  access: PartnerAuthorized;
  viewer: PartnerViewer;
  locale: PartnerLocale;
  t: PartnerMessages;
  organizationName: string;
  partnerName: string;
}

/** Every partner-portal page (V2-2): the partner's access (requirePartnerPage), their language, the names shown. */
export async function partnerContext(href: string): Promise<PartnerContext> {
  const access = await requirePartnerPage(href);
  const { viewer } = access;
  const [jar, h, org, partner] = await Promise.all([
    cookies(),
    headers(),
    db.organization.findUnique({ where: { id: viewer.organizationId }, select: { name: true } }),
    db.partner.findFirst({ where: { id: viewer.partnerId, organizationId: viewer.organizationId }, select: { name: true } }),
  ]);
  const locale = negotiatePartnerLocale({ cookie: jar.get(PARTNER_LOCALE_COOKIE)?.value, acceptLanguage: h.get("accept-language") });
  return { access, viewer, locale, t: partnerMessages(locale), organizationName: org?.name ?? "", partnerName: partner?.name ?? "" };
}
