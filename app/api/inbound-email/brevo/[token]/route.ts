import { brevoItems, brevoItemToMime, BrevoPayloadError } from "@/lib/channels/email/brevo";
import { secretMatches, webhookOrganization } from "@/lib/server/channels/email/webhook";
import { MAX_EMAIL_BYTES, ingestInboundEmail } from "@/lib/server/channels/email/process";
import { AppError } from "@/lib/server/errors";
import { errorResponse, handle, readBodyBytes } from "@/lib/server/http";

/**
 * POST /api/inbound-email/brevo/<token>: Brevo's « Inbound parsing » webhook (lot 7b, docs/DEPLOIEMENT.md) for the
 * organization's receiving address <token> (Synchronisation → E-mails, the same token as /api/inbound-email/<token>).
 * Off unless BREVO_INBOUND_SECRET is set (404). Brevo doesn't sign its webhooks: the webhook is created with
 * auth { type: "bearer", token: BREVO_INBOUND_SECRET } (or a custom header X-Sigma-Webhook-Secret), checked here in
 * constant time before anything else (401). Body: Brevo's JSON { items: [...] }, 50 items and 12 MB at most; each item
 * is written back as a MIME message (lib/channels/email/brevo.ts) and goes through ingestInboundEmail like any other.
 * 202 { results: [{ id, status, duplicate }] }; an item over 5 MB is skipped ({ status: "TOO_LARGE" }).
 */

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const MAX_BODY = 12 * 1024 * 1024;

export const POST = handle(async (request: Request, ctx: RouteContext<"/api/inbound-email/brevo/[token]">) => {
  const secret = process.env.BREVO_INBOUND_SECRET?.trim();
  if (!secret) return errorResponse(404, "NOT_FOUND", "Adresse inconnue.");
  if (!secretMatches(request, secret)) return errorResponse(401, "UNAUTHORIZED", "Secret du webhook invalide.");
  const type = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Type accepté : application/json.");
  const body = await readBodyBytes(request, MAX_BODY);
  let items;
  try {
    items = brevoItems(JSON.parse(new TextDecoder().decode(body)));
  } catch (e) {
    if (e instanceof BrevoPayloadError) throw new AppError(400, "INVALID_INPUT", e.message);
    throw new AppError(400, "INVALID_JSON", "Corps JSON invalide.");
  }
  const organizationId = await webhookOrganization(request, (await ctx.params).token, items.length);
  if (organizationId instanceof Response) return organizationId;
  const results = [];
  for (const item of items) {
    const raw = brevoItemToMime(item);
    if (raw.byteLength > MAX_EMAIL_BYTES) {
      results.push({ id: null, status: "TOO_LARGE", duplicate: false });
      continue;
    }
    const r = await ingestInboundEmail({ organizationId, raw, via: "WEBHOOK" });
    results.push({ id: r.id, status: r.status, duplicate: r.duplicate });
  }
  return Response.json({ results }, { status: 202, headers });
});
