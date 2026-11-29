import { whatsappWebhookProvider } from "@/lib/channels/messaging/whatsapp";
import { ingestInboundMessages } from "@/lib/server/messaging/inbound";
import { errorResponse, handle, readBodyBytes } from "@/lib/server/http";
import { runInOrganization } from "@/lib/server/rls";

/**
 * The WhatsApp webhook (Lot 8), shaped for a WhatsApp Business provider — NONE is chosen (the associés' choice, with
 * its cost and loi 09-08 transfer question). Without a provider (lib/channels/messaging/whatsapp.ts) both methods
 * answer 404 « WhatsApp non configuré » and nothing is read. With one:
 * - GET: the provider's subscription handshake (e.g. hub.challenge), answered as the provider says, else 403;
 * - POST: the provider's signature is checked first (else 401), then each message is threaded to the sender's stay or
 *   conversation (lib/server/messaging/inbound.ts); a message delivered twice is added once (its id). 200 { received,
 *   duplicates, failed }. 1 MB per delivery. Never cached, never indexed.
 */

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const MAX_BYTES = 1024 * 1024;

const disabled = () => errorResponse(404, "WHATSAPP_DISABLED", "WhatsApp non configuré : aucun fournisseur n'est choisi.");

export const GET = handle(async (request: Request) => {
  const provider = whatsappWebhookProvider();
  if (!provider) return disabled();
  const answer = provider.verify(new URL(request.url));
  if (answer === null) return errorResponse(403, "FORBIDDEN", "Vérification refusée.");
  return new Response(answer, { status: 200, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
});

export const POST = handle(async (request: Request) => {
  const provider = whatsappWebhookProvider();
  if (!provider) return disabled();
  const body = await readBodyBytes(request, MAX_BYTES);
  if (!(await provider.authenticate(request.headers, body))) return errorResponse(401, "BAD_SIGNATURE", "Signature invalide.");
  const total = { received: 0, duplicates: 0, failed: 0 };
  for (const batch of await provider.parse(body)) {
    // Each batch is one organization's (the provider maps the receiving number): confined to it in the database.
    const r = await runInOrganization(batch.organizationId, () => ingestInboundMessages(batch.organizationId, batch.messages.filter((m) => m.channel === "WHATSAPP")));
    total.received += r.received;
    total.duplicates += r.duplicates;
    total.failed += r.failed;
  }
  return Response.json(total, { status: 200, headers });
});
