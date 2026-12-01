import { checkAccess } from "@/lib/server/authz";
import { privateFileResponse } from "@/lib/server/files";
import { errorResponse, handle } from "@/lib/server/http";
import { readCoproFile } from "@/lib/server/syndic/files";

/**
 * GET /admin/syndic/fichiers/<fileId> → a copropriété's file (V2-5): to the associés of its organization, and a ticket's
 * photo to the agent the ticket is assigned to. Anything else is the same 404.
 */
export const GET = handle(async (request: Request, ctx: RouteContext<"/admin/syndic/fichiers/[fileId]">) => {
  const { fileId } = await ctx.params;
  const missing = () => errorResponse(404, "NOT_FOUND", "Fichier introuvable.");
  const access = await checkAccess(["ADMIN", "AGENT"], { headers: request.headers });
  if (!access.ok) return missing();
  const f = await readCoproFile({ organizationId: access.organizationId, staff: { userId: access.user.id, role: access.user.role as "ADMIN" | "AGENT" } }, fileId);
  if (!f) return missing();
  return privateFileResponse(f.bytes, f.contentType, f.filename, true);
});
