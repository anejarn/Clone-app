import { RESIDENT_SERVICES_PATH } from "@/lib/admin/sections";
import { requireAdminApi } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { privateFileResponse } from "@/lib/server/files";
import { errorResponse, handle } from "@/lib/server/http";
import { reportFileName, reportPdf } from "@/lib/server/resident/report";

/** GET /admin/services-residents/<id>/rapport → the report PDF of a resident's service done (V2-6), associés only. */
export const GET = handle(async (request: Request, ctx: RouteContext<"/admin/services-residents/[id]/rapport">) => {
  const { id } = await ctx.params;
  const access = await requireAdminApi(request, RESIDENT_SERVICES_PATH);
  const missing = () => errorResponse(404, "NOT_FOUND", "Document introuvable.");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return missing();
  const r = await db.residentRequest.findFirst({ where: { id, organizationId: access.organizationId, status: "DONE" }, select: { kind: true } });
  const pdf = r && (await reportPdf(access.organizationId, id));
  if (!r || !pdf) return missing();
  return privateFileResponse(pdf, "application/pdf", reportFileName(id, r.kind), true);
});
