import { checkAccess } from "@/lib/server/authz";
import { privateFileResponse } from "@/lib/server/files";
import { errorResponse, handle } from "@/lib/server/http";
import { ownerScope } from "@/lib/server/resident/common";
import { reportFileName, reportPdf } from "@/lib/server/resident/report";
import { scopeReportAllowed } from "@/lib/server/resident/views";

/**
 * GET /proprietaire/services/<requestId>/rapport → the report PDF of the owner's own request, done (V2 completion), in
 * the language of the request; another owner's, another organization's or an unknown one is the same 404.
 */
export const GET = handle(async (request: Request, ctx: RouteContext<"/proprietaire/services/[requestId]/rapport">) => {
  const { requestId } = await ctx.params;
  const missing = () => errorResponse(404, "NOT_FOUND", "Document introuvable.");
  const access = await checkAccess(["OWNER"], { headers: request.headers });
  if (!access.ok) return missing();
  const allowed = await scopeReportAllowed(ownerScope({ userId: access.user.id, organizationId: access.organizationId }), requestId).catch(() => null);
  if (!allowed) return missing();
  const pdf = await reportPdf(access.organizationId, requestId);
  if (!pdf) return missing();
  return privateFileResponse(pdf, "application/pdf", reportFileName(requestId, allowed.kind), true);
});
