import { checkAccess } from "@/lib/server/authz";
import { errorResponse, handle } from "@/lib/server/http";
import { ownerScope } from "@/lib/server/resident/common";
import { scopeRequestPhoto } from "@/lib/server/resident/views";

/** GET /proprietaire/services/<requestId>/photos/<photoId> → a photo of the owner's own request (V2 completion); 404 otherwise. */
export const GET = handle(async (request: Request, ctx: RouteContext<"/proprietaire/services/[requestId]/photos/[photoId]">) => {
  const { requestId, photoId } = await ctx.params;
  const missing = () => errorResponse(404, "NOT_FOUND", "Photo introuvable.");
  const access = await checkAccess(["OWNER"], { headers: request.headers });
  if (!access.ok) return missing();
  const file = await scopeRequestPhoto(ownerScope({ userId: access.user.id, organizationId: access.organizationId }), requestId, photoId).catch(() => null);
  if (!file) return missing();
  return new Response(file.bytes as Uint8Array<ArrayBuffer>, {
    headers: { "Content-Type": file.contentType, "Content-Length": String(file.bytes.byteLength), "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'; sandbox" },
  });
});
