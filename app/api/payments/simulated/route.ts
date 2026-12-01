import { revalidateTag } from "next/cache";
import { TAGS } from "@/lib/data/repo";
import { paymentsProvider } from "@/lib/payments";
import { SimulatedPaymentProvider } from "@/lib/payments/simulated";
import { AppError } from "@/lib/server/errors";
import { handle, readBodyBytes } from "@/lib/server/http";
import { processCallback } from "@/lib/server/payments/callback";

/**
 * POST /api/payments/simulated (V2-1, PAYMENTS_PROVIDER=simulated only): the simulated bank's page posts the tester's
 * choice (success, failure, cancel) here. Like a real gateway, the bank then notifies Sigma server to server — the very
 * same signed callback as POST /api/payments/callback/simulated, through the same code — and sends the browser back to
 * Sigma's return page (303). The page's parameters are signed: a changed amount or return URL is refused.
 */

const OUTCOMES = { success: "SUCCEEDED", failure: "FAILED", cancel: "CANCELLED" } as const;

export const POST = handle(async (request: Request) => {
  // The page is served with « Referrer-Policy: no-referrer »: its form posts with « Origin: null ». Another site's
  // origin is refused; the page's parameters are signed anyway.
  const sender = request.headers.get("origin");
  if (sender && sender !== "null" && sender !== new URL(request.url).origin) throw new AppError(403, "BAD_ORIGIN", "Origine non autorisée.");
  const provider = paymentsProvider();
  if (!(provider instanceof SimulatedPaymentProvider)) throw new AppError(404, "NOT_FOUND", "Introuvable.");
  const form = new URLSearchParams(new TextDecoder().decode(await readBodyBytes(request, 8 * 1024)));
  const page = provider.verifyPage(Object.fromEntries(form));
  const outcome = OUTCOMES[(form.get("outcome") ?? "") as keyof typeof OUTCOMES];
  if (!page || !outcome) throw new AppError(400, "INVALID_INPUT", "Page de paiement simulée invalide ou expirée.");
  const origin = new URL(request.url).origin;
  const cb = provider.callbackFor({ ref: page.ref, amountCents: page.amountCents, currency: page.currency }, outcome);
  const r = await processCallback(provider.name, cb.body, cb.headers, origin);
  if (r.outcome === "APPLIED") revalidateTag(TAGS.availability, "max");
  return new Response(null, { status: 303, headers: { Location: new URL(page.return, origin).toString(), "Cache-Control": "no-store" } });
});
