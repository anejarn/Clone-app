import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { errorResponse } from "../../http";
import { clientKey } from "../../rate-limit";
import { organizationOfInboundToken } from "./address";
import { inboundLimits } from "./limits";

/**
 * The organization of a booking e-mail webhook call (/api/inbound-email/<token> and its Brevo variant), or the error
 * response: 429 after 20 bad tokens per client address in 10 minutes, 404 for an unknown or revoked token, 429 past
 * 120 messages per organization in 10 minutes (`messages` counts against that limit).
 */
export async function webhookOrganization(request: Request, token: string, messages = 1): Promise<string | Response> {
  const client = clientKey(request.headers);
  if (client && inboundLimits.badTokens.blocked(client)) return errorResponse(429, "TOO_MANY_REQUESTS", "Trop de tentatives.");
  const organizationId = await organizationOfInboundToken(token);
  if (!organizationId) {
    if (client) inboundLimits.badTokens.fail(client);
    return errorResponse(404, "NOT_FOUND", "Adresse inconnue.");
  }
  for (let i = 0; i < messages; i++) {
    if (!inboundLimits.perOrganization.take(organizationId)) return errorResponse(429, "TOO_MANY_REQUESTS", "Trop de messages : réessayez dans quelques minutes.");
  }
  return organizationId;
}

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();

/** Whether the request carries the webhook's shared secret (Authorization: Bearer, or X-Sigma-Webhook-Secret), compared in constant time. */
export function secretMatches(request: Request, secret: string): boolean {
  const auth = request.headers.get("authorization") ?? "";
  const given = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : (request.headers.get("x-sigma-webhook-secret") ?? "").trim();
  return !!given && timingSafeEqual(digest(given), digest(secret));
}
