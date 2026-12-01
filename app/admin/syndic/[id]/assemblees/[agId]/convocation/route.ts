import { requireAdminApi } from "@/lib/server/authz";
import { privateFileResponse } from "@/lib/server/files";
import { errorResponse, handle } from "@/lib/server/http";
import { convocationPdf } from "@/lib/server/syndic/assemblies";

/** GET /admin/syndic/<id>/assemblees/<agId>/convocation → the generic convocation PDF (V2-5; a draft shows its preview). Associés only. */
export const GET = handle(async (request: Request, ctx: RouteContext<"/admin/syndic/[id]/assemblees/[agId]/convocation">) => {
  const access = await requireAdminApi(request, "/admin/syndic");
  const { id, agId } = await ctx.params;
  const pdf = await convocationPdf(access.organizationId, id, agId).catch(() => null);
  if (!pdf) return errorResponse(404, "NOT_FOUND", "Document introuvable.");
  return privateFileResponse(pdf, "application/pdf", "convocation.pdf", true);
});
