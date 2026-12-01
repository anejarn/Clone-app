import { checkAccess } from "@/lib/server/authz";
import { privateFileResponse } from "@/lib/server/files";
import { errorResponse, handle } from "@/lib/server/http";
import { minutesPdf } from "@/lib/server/syndic/assemblies";
import { db } from "@/lib/server/db";
import { coownerLocale } from "@/lib/server/syndic/context";

/** GET /copropriete/<id>/assemblees/<agId>/pv → the procès-verbal PDF of a closed assembly (V2-5), to its copropriétaires only, in the portal's language (Arabic: French, see lib/i18n/documents). */
export const GET = handle(async (request: Request, ctx: RouteContext<"/copropriete/[id]/assemblees/[agId]/pv">) => {
  const { id, agId } = await ctx.params;
  const missing = () => errorResponse(404, "NOT_FOUND", "Document introuvable.");
  const access = await checkAccess(["COOWNER"], { headers: request.headers });
  if (!access.ok) return missing();
  if (!(await db.coproOwner.count({ where: { userId: access.user.id, organizationId: access.organizationId, coproprieteId: id } }))) return missing();
  const pdf = await minutesPdf(access.organizationId, id, agId, await coownerLocale()).catch(() => null);
  if (!pdf) return missing();
  return privateFileResponse(pdf, "application/pdf", "proces-verbal.pdf", true);
});
