import { getCurrentUser } from "@/lib/server/auth";
import { runInOrganization } from "@/lib/server/db-scope";
import { handle } from "@/lib/server/http";
import { receiptPdf } from "@/lib/server/payments/notify";
import { payerPayment } from "@/lib/server/payments/views";

/**
 * GET /paiement/recu/<id>?k=<key> (V2-1): the receipt PDF of a succeeded payment, for its payer (the return link's key,
 * or the signed-in payer). Anything else: 404. The team downloads it from Paiements (/admin/paiements/<id>/recu).
 */

export const GET = handle(async (request: Request, ctx: RouteContext<"/paiement/recu/[id]">) => {
  const { id } = await ctx.params;
  const key = new URL(request.url).searchParams.get("k") ?? undefined;
  const user = await getCurrentUser(request.headers);
  const p = await payerPayment(id, { key, userId: user?.id ?? null });
  const pdf = p && p.status === "SUCCEEDED" ? await runInOrganization(p.organizationId, () => receiptPdf(p.id)) : null;
  if (!pdf) return new Response("Introuvable", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(pdf.bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${pdf.filename}"`, "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } });
});
