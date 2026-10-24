import type { InboundMessage } from "./types";

/**
 * WhatsApp receiving (Lot 8): the slot for a WhatsApp Business provider (Meta's Cloud API directly, or a provider such
 * as a BSP) — NONE is chosen: that choice, its cost per conversation and its loi 09-08 transfer question are the
 * associés'. Until one is set (setWhatsappWebhookProvider at start-up), POST /api/messaging/whatsapp answers 404
 * « WhatsApp non configuré » and nothing is received; sending goes through lib/notifications (a notifier that declares
 * the "whatsapp" channel), else the team's wa.me link.
 *
 * A provider implements:
 * - verify(): the subscription handshake some providers do with a GET (e.g. hub.mode / hub.verify_token /
 *   hub.challenge): the answer to send back, or null to refuse;
 * - authenticate(): checks the POST's signature (e.g. an HMAC of the body with the app secret) before anything is read;
 * - parse(): the messages of a delivery, with the organization they are for (the provider maps its phone number id to
 *   an organization); each message's id makes the delivery idempotent (one message per organization, channel and id).
 */

export interface WhatsappWebhookBatch {
  organizationId: string;
  messages: InboundMessage[];
}

export interface WhatsappWebhookProvider {
  readonly name: string;
  verify(url: URL): string | null;
  authenticate(headers: Headers, body: Uint8Array): Promise<boolean>;
  parse(body: Uint8Array): Promise<WhatsappWebhookBatch[]>;
}

let provider: WhatsappWebhookProvider | null = null;

export function whatsappWebhookProvider(): WhatsappWebhookProvider | null {
  return provider;
}

/** The chosen provider, at start-up; tests set a fake one. undefined / null: none (the webhook is off). */
export function setWhatsappWebhookProvider(p: WhatsappWebhookProvider | null | undefined) {
  provider = p ?? null;
}
