import { requireAdminApi } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { errorResponse, handle, ID_RE } from "@/lib/server/http";
import { receiptPdf } from "@/lib/server/payments/notify";

/**
 * GET /api/admin/payments/<id>/receipt (V2-1) → the receipt PDF of a succeeded payment, to the associés of its
 * organization (double authentification): 401 / 403 otherwise; another organization's payment is 404.
 */
export const GET = handle(async (request: Request, ctx: RouteContext<"/api/admin/payments/[id]/receipt">) => {
  const missing = () => errorResponse(404, "NOT_FOUND", "Paiement introuvable.");
  const { id } = await ctx.params;
  if (!ID_RE.test(id)) return missing();
  const access = await requireAdminApi(request, "/admin/paiements");
  const p = await db.payment.findFirst({ where: { id, organizationId: access.organizationId }, select: { id: true } });
  const pdf = p && (await receiptPdf(p.id));
  if (!pdf) return missing();
  return new Response(new Uint8Array(pdf.bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${pdf.filename}"`, "Cache-Control": "private, no-store, max-age=0", "X-Robots-Tag": "noindex, nofollow" } });
});
