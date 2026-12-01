import { checkAccess } from "@/lib/server/authz";
import { errorResponse, handle } from "@/lib/server/http";
import { partnerJobPhoto } from "@/lib/server/resident/partner";

/** GET /partenaire/interventions/<id>/photos/<photoId> → a photo of a job given to the partner (V2-6); 404 otherwise. */
export const GET = handle(async (request: Request, ctx: RouteContext<"/partenaire/interventions/[id]/photos/[photoId]">) => {
  const { id, photoId } = await ctx.params;
  const missing = () => errorResponse(404, "NOT_FOUND", "Photo introuvable.");
  const access = await checkAccess(["PARTNER"], { headers: request.headers });
  if (!access.ok || !access.user.partnerId) return missing();
  const file = await partnerJobPhoto({ userId: access.user.id, organizationId: access.organizationId, partnerId: access.user.partnerId }, id, photoId);
  if (!file) return missing();
  return new Response(file.bytes as Uint8Array<ArrayBuffer>, {
    headers: { "Content-Type": file.contentType, "Content-Length": String(file.bytes.byteLength), "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'; sandbox" },
  });
});
