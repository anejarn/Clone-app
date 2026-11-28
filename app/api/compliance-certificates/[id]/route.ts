import { checkAccess } from "@/lib/server/authz";
import { privateFileResponse } from "@/lib/server/files";
import { errorResponse, handle, ID_RE } from "@/lib/server/http";
import { certificatePdf } from "@/lib/server/quality/compliance";

/**
 * GET /api/compliance-certificates/<listingId> → the home's compliance certificate (Lot 11, PDF drawn now from the live
 * data, audited): to the associés of its organization and to the home's owner; anything else is the same 404.
 */
export const GET = handle(async (request: Request, ctx: RouteContext<"/api/compliance-certificates/[id]">) => {
  const missing = () => errorResponse(404, "NOT_FOUND", "Logement introuvable.");
  const { id } = await ctx.params;
  if (!ID_RE.test(id)) return missing();
  const access = await checkAccess(["ADMIN", "OWNER"], { headers: request.headers });
  if (!access.ok) return missing();
  const file = await certificatePdf({ userId: access.user.id, role: access.user.role, organizationId: access.organizationId }, id);
  if (!file) return missing();
  return privateFileResponse(file.bytes, "application/pdf", file.filename);
});
