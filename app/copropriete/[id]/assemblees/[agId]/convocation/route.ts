import { checkAccess } from "@/lib/server/authz";
import { privateFileResponse } from "@/lib/server/files";
import { errorResponse, handle } from "@/lib/server/http";
import { convocationPdf } from "@/lib/server/syndic/assemblies";
import { lotCollator } from "@/lib/server/syndic/common";
import { db } from "@/lib/server/db";
import { coownerLocale } from "@/lib/server/syndic/context";

/**
 * GET /copropriete/<id>/assemblees/<agId>/convocation → the convocation PDF addressed to the copropriétaire (V2-5),
 * once the assembly is convened; only to a COOWNER copropriétaire of the copropriété (else 404).
 */
export const GET = handle(async (request: Request, ctx: RouteContext<"/copropriete/[id]/assemblees/[agId]/convocation">) => {
  const { id, agId } = await ctx.params;
  const missing = () => errorResponse(404, "NOT_FOUND", "Document introuvable.");
  const access = await checkAccess(["COOWNER"], { headers: request.headers });
  if (!access.ok) return missing();
  const owner = await db.coproOwner.findFirst({ where: { userId: access.user.id, organizationId: access.organizationId, coproprieteId: id }, select: { name: true, ownerships: { select: { lot: { select: { number: true } } } } } });
  if (!owner) return missing();
  const pdf = await convocationPdf(access.organizationId, id, agId, { name: owner.name, lots: owner.ownerships.map((o) => o.lot.number).sort(lotCollator.compare) }, await coownerLocale()).catch(() => null);
  if (!pdf) return missing();
  return privateFileResponse(pdf, "application/pdf", "convocation.pdf", true);
});
