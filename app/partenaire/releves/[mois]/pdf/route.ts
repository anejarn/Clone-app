import { cookies } from "next/headers";
import { isMonth } from "@/lib/finance/months";
import { negotiatePartnerLocale, PARTNER_LOCALE_COOKIE } from "@/lib/i18n/partner";
import { partnerStatementFileName } from "@/lib/partner/statement";
import { renderPartnerStatementPdf } from "@/lib/partner/statement-pdf";
import { checkAccess } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { privateFileResponse } from "@/lib/server/files";
import { errorResponse, handle } from "@/lib/server/http";
import { partnerStatement } from "@/lib/server/partner/portal";

/**
 * GET /partenaire/releves/<yyyy-MM>/pdf → the partner's statement of that month as a PDF (V2-2), drawn on request from
 * the requests carried out (lib/partner/statement-pdf.ts), in the portal's language (Arabic: French, lib/i18n/documents). Only to a PARTNER account, for its own partner in its own
 * organization; anything else (anonymous, another role, a malformed month) is the same 404.
 */
export const GET = handle(async (request: Request, ctx: RouteContext<"/partenaire/releves/[mois]/pdf">) => {
  const missing = () => errorResponse(404, "NOT_FOUND", "Relevé introuvable.");
  const { mois } = await ctx.params;
  if (!isMonth(mois)) return missing();
  const access = await checkAccess(["PARTNER"], { headers: request.headers });
  if (!access.ok || !access.user.partnerId) return missing();
  const v = { organizationId: access.organizationId, partnerId: access.user.partnerId };
  const [statement, org, partner] = await Promise.all([
    partnerStatement(v, mois),
    db.organization.findUniqueOrThrow({ where: { id: v.organizationId }, select: { name: true, legalName: true, legalAddress: true, ice: true } }),
    db.partner.findFirstOrThrow({ where: { id: v.partnerId, organizationId: v.organizationId }, select: { name: true } }),
  ]);
  if (!statement) return missing();
  const jar = await cookies();
  const locale = negotiatePartnerLocale({ cookie: jar.get(PARTNER_LOCALE_COOKIE)?.value, acceptLanguage: request.headers.get("accept-language") });
  const bytes = await renderPartnerStatementPdf({ organization: org, partnerName: partner.name, statement }, new Date(), locale);
  return privateFileResponse(Buffer.from(bytes), "application/pdf", partnerStatementFileName(mois, partner.name), false);
});
