import { requireAdminApi } from "@/lib/server/authz";
import { errorResponse, handle, wellFormedId } from "@/lib/server/http";
import { readAttachment } from "@/lib/server/messaging/inbox";

/**
 * GET /api/admin/messagerie/pieces/<messageId>/<index> → an attachment of a received message (Lot 8), decrypted (stored
 * encrypted in lib/storage: lib/secrets/messaging.ts). Associés of its organization only (roles of /admin/messagerie);
 * anything else is 404, so the answer never tells whether it exists. Never cached, sandboxed, downloaded rather than
 * shown for PDFs.
 */
export const GET = handle(async (request: Request, ctx: RouteContext<"/api/admin/messagerie/pieces/[id]/[index]">) => {
  const access = await requireAdminApi(request, "/admin/messagerie");
  const p = await ctx.params;
  const id = wellFormedId(p.id, "Pièce jointe introuvable.");
  const index = /^[0-4]$/.test(p.index) ? Number(p.index) : -1;
  const a = index < 0 ? null : await readAttachment(access, id, index);
  if (!a) return errorResponse(404, "NOT_FOUND", "Pièce jointe introuvable.");
  const safeName = a.name.replace(/[^\w.\- ]+/g, "_").slice(0, 100) || "piece-jointe";
  return new Response(a.bytes as Uint8Array<ArrayBuffer>, {
    headers: {
      "Content-Type": a.contentType,
      "Content-Length": String(a.bytes.byteLength),
      "Content-Disposition": `${a.contentType === "application/pdf" ? "attachment" : "inline"}; filename="${safeName}"`,
      "Cache-Control": "private, no-store, max-age=0",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
});
