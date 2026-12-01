import { checkAccess } from "@/lib/server/authz";
import { errorResponse, handle } from "@/lib/server/http";
import { myRequestPhoto } from "@/lib/server/resident/views";

/** GET /copropriete/<id>/services/<requestId>/photos/<photoId> → a photo of the resident's own request (V2-6); 404 otherwise. */
export const GET = handle(async (request: Request, ctx: RouteContext<"/copropriete/[id]/services/[requestId]/photos/[photoId]">) => {
  const { id, requestId, photoId } = await ctx.params;
  const missing = () => errorResponse(404, "NOT_FOUND", "Photo introuvable.");
  const access = await checkAccess(["COOWNER"], { headers: request.headers });
  if (!access.ok) return missing();
  const file = await myRequestPhoto({ userId: access.user.id, organizationId: access.organizationId }, id, requestId, photoId).catch(() => null);
  if (!file) return missing();
  return new Response(file.bytes as Uint8Array<ArrayBuffer>, {
    headers: { "Content-Type": file.contentType, "Content-Length": String(file.bytes.byteLength), "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'; sandbox" },
  });
});
