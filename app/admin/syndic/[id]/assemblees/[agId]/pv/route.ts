import { requireAdminApi } from "@/lib/server/authz";
import { privateFileResponse } from "@/lib/server/files";
import { errorResponse, handle } from "@/lib/server/http";
import { minutesPdf } from "@/lib/server/syndic/assemblies";

/** GET /admin/syndic/<id>/assemblees/<agId>/pv → the procès-verbal PDF of a closed assembly (V2-5). Associés only. */
export const GET = handle(async (request: Request, ctx: RouteContext<"/admin/syndic/[id]/assemblees/[agId]/pv">) => {
  const access = await requireAdminApi(request, "/admin/syndic");
  const { id, agId } = await ctx.params;
  const pdf = await minutesPdf(access.organizationId, id, agId).catch(() => null);
  if (!pdf) return errorResponse(404, "NOT_FOUND", "Document introuvable.");
  return privateFileResponse(pdf, "application/pdf", "proces-verbal.pdf", true);
});
