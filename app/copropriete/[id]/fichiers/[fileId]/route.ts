import { checkAccess } from "@/lib/server/authz";
import { privateFileResponse } from "@/lib/server/files";
import { errorResponse, handle } from "@/lib/server/http";
import { readCoproFile } from "@/lib/server/syndic/files";

/**
 * GET /copropriete/<id>/fichiers/<fileId> → a file of the copropriété (supplier invoice, ticket photo, assembly
 * document; V2-5), only to a COOWNER who is a copropriétaire of it, in its organization. Anything else is the same 404.
 */
export const GET = handle(async (request: Request, ctx: RouteContext<"/copropriete/[id]/fichiers/[fileId]">) => {
  const { id, fileId } = await ctx.params;
  const missing = () => errorResponse(404, "NOT_FOUND", "Fichier introuvable.");
  const access = await checkAccess(["COOWNER"], { headers: request.headers });
  if (!access.ok) return missing();
  const f = await readCoproFile({ organizationId: access.organizationId, coowner: { userId: access.user.id, organizationId: access.organizationId } }, fileId, id);
  if (!f) return missing();
  return privateFileResponse(f.bytes, f.contentType, f.filename, true);
});
