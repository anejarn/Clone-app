import { checkAccess } from "@/lib/server/authz";
import { privateFileResponse } from "@/lib/server/files";
import { errorResponse, handle } from "@/lib/server/http";
import { minutesPdf } from "@/lib/server/syndic/assemblies";
import { db } from "@/lib/server/db";

/** GET /copropriete/<id>/assemblees/<agId>/pv → the procès-verbal PDF of a closed assembly (V2-5), to its copropriétaires only. */
export const GET = handle(async (request: Request, ctx: RouteContext<"/copropriete/[id]/assemblees/[agId]/pv">) => {
  const { id, agId } = await ctx.params;
  const missing = () => errorResponse(404, "NOT_FOUND", "Document introuvable.");
  const access = await checkAccess(["COOWNER"], { headers: request.headers });
  if (!access.ok) return missing();
  if (!(await db.coproOwner.count({ where: { userId: access.user.id, organizationId: access.organizationId, coproprieteId: id } }))) return missing();
  const pdf = await minutesPdf(access.organizationId, id, agId).catch(() => null);
  if (!pdf) return missing();
  return privateFileResponse(pdf, "application/pdf", "proces-verbal.pdf", true);
});
