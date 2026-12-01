import { checkAccess } from "@/lib/server/authz";
import { privateFileResponse } from "@/lib/server/files";
import { errorResponse, handle } from "@/lib/server/http";
import { reportFileName, reportPdf } from "@/lib/server/resident/report";
import { myReportAllowed } from "@/lib/server/resident/views";

/** GET /copropriete/<id>/services/<requestId>/rapport → the report (visit report) PDF of the resident's own request, done (V2-6). */
export const GET = handle(async (request: Request, ctx: RouteContext<"/copropriete/[id]/services/[requestId]/rapport">) => {
  const { id, requestId } = await ctx.params;
  const missing = () => errorResponse(404, "NOT_FOUND", "Document introuvable.");
  const access = await checkAccess(["COOWNER"], { headers: request.headers });
  if (!access.ok) return missing();
  const viewer = { userId: access.user.id, organizationId: access.organizationId };
  const allowed = await myReportAllowed(viewer, id, requestId).catch(() => null);
  if (!allowed) return missing();
  const pdf = await reportPdf(access.organizationId, requestId);
  if (!pdf) return missing();
  return privateFileResponse(pdf, "application/pdf", reportFileName(requestId, allowed.kind), true);
});
