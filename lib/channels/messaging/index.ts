import "server-only";
import { delivers, notifier } from "../../notifications";
import type { MessageChannel } from "../../generated/prisma/enums";
import type { ChannelCapabilities, MessagingAdapter, OutboundMessage, SendResult } from "./types";
import { whatsappWebhookProvider } from "./whatsapp";

/**
 * The messaging adapters (Lot 8), one per channel: adapterFor(channel).send(message) and .capabilities(). Today:
 * - EMAIL and WHATSAPP send through lib/notifications (the notifier a provider plugs into): with the default notifier
 *   (none chosen) nothing is delivered → MANUAL, the team uses the mailto: / wa.me link. Receiving: e-mails through the
 *   organization's receiving address (lib/server/channels/email/process.ts → inbox), WhatsApp through
 *   POST /api/messaging/whatsapp once a WhatsApp Business provider is configured (lib/channels/messaging/whatsapp.ts);
 * - AIRBNB, BOOKING, AGODA, TRIPCOM: the platforms' messaging. Their guests' messages arrive as notification e-mails;
 *   answering in Sigma needs the platforms' official APIs (V3-8): until then « Non disponible — API officielle requise
 *   (V3-8) », the team copies the reply into the platform's app. An official API is plugged in here, by replacing the
 *   platform's adapter (setMessagingAdapter), without touching the inbox;
 * - SMS: no provider (manual copy); NOTE: internal, never sent.
 */

const PLATFORM_LABEL: Partial<Record<MessageChannel, string>> = { AIRBNB: "Airbnb", BOOKING: "Booking.com", AGODA: "Agoda", TRIPCOM: "Trip.com" };

export const PLATFORM_CHANNELS: readonly MessageChannel[] = ["AIRBNB", "BOOKING", "AGODA", "TRIPCOM"];

class NotifierAdapter implements MessagingAdapter {
  constructor(
    readonly channel: "EMAIL" | "WHATSAPP",
    private readonly via: "email" | "whatsapp",
  ) {}

  capabilities(): ChannelCapabilities {
    const n = notifier();
    const canSend = delivers(this.via, n);
    const receive = this.channel === "EMAIL" ? true : !!whatsappWebhookProvider();
    return {
      channel: this.channel,
      canSend,
      canReceive: receive,
      manual: this.via,
      provider: canSend ? n.name : null,
      status: canSend
        ? `Envoyé par ${n.name}.`
        : this.channel === "EMAIL"
          ? "Envoi manuel : aucun fournisseur d'e-mail n'est choisi — « Ouvrir l'e-mail » ouvre votre messagerie."
          : "Envoi manuel : aucun fournisseur WhatsApp n'est choisi — « Ouvrir WhatsApp » ouvre la conversation sur votre téléphone.",
    };
  }

  async send(m: OutboundMessage): Promise<SendResult> {
    const address = this.via === "email" ? m.to.email : m.to.phone;
    if (!address) return { status: "MANUAL", reason: "NO_ADDRESS" };
    const n = notifier();
    if (!delivers(this.via, n)) return { status: "MANUAL", reason: "NO_PROVIDER" };
    try {
      const r = await n.send({
        kind: `message.${m.kind}`,
        to: { name: m.to.name, email: this.via === "email" ? m.to.email : null, phone: this.via === "whatsapp" ? m.to.phone : null },
        subject: m.subject,
        text: m.text,
        channels: [this.via],
      });
      return r.delivered ? { status: "SENT", provider: n.name } : { status: "MANUAL", reason: "NO_PROVIDER" };
    } catch (e) {
      return { status: "FAILED", provider: n.name, error: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
    }
  }
}

/** A platform's messaging without its official API: nothing can be sent from Sigma. */
class PlatformSlotAdapter implements MessagingAdapter {
  constructor(readonly channel: MessageChannel) {}

  capabilities(): ChannelCapabilities {
    const name = PLATFORM_LABEL[this.channel] ?? "la plateforme";
    return {
      channel: this.channel,
      canSend: false,
      canReceive: true,
      manual: "copy",
      provider: null,
      status: `Non disponible — API officielle requise (V3-8) : copiez le message et collez-le dans la messagerie ${name}.`,
    };
  }

  async send(): Promise<SendResult> {
    return { status: "MANUAL", reason: "PLATFORM_API_REQUIRED" };
  }
}

class ManualAdapter implements MessagingAdapter {
  constructor(readonly channel: MessageChannel) {}

  capabilities(): ChannelCapabilities {
    return this.channel === "NOTE"
      ? { channel: "NOTE", canSend: false, canReceive: false, manual: null, provider: null, status: "Note interne : jamais envoyée au voyageur." }
      : { channel: this.channel, canSend: false, canReceive: false, manual: "copy", provider: null, status: "Aucun fournisseur SMS : copiez le message." };
  }

  async send(): Promise<SendResult> {
    return { status: "MANUAL", reason: this.channel === "NOTE" ? "INTERNAL" : "NO_PROVIDER" };
  }
}

const defaults = (): Record<MessageChannel, MessagingAdapter> => ({
  EMAIL: new NotifierAdapter("EMAIL", "email"),
  WHATSAPP: new NotifierAdapter("WHATSAPP", "whatsapp"),
  AIRBNB: new PlatformSlotAdapter("AIRBNB"),
  BOOKING: new PlatformSlotAdapter("BOOKING"),
  AGODA: new PlatformSlotAdapter("AGODA"),
  TRIPCOM: new PlatformSlotAdapter("TRIPCOM"),
  SMS: new ManualAdapter("SMS"),
  NOTE: new ManualAdapter("NOTE"),
});

let adapters = defaults();

export function adapterFor(channel: MessageChannel): MessagingAdapter {
  return adapters[channel];
}

/** An official platform API (V3-8) or a provider's own adapter; undefined puts the default back. Tests use it too. */
export function setMessagingAdapter(channel: MessageChannel, adapter: MessagingAdapter | undefined) {
  adapters = { ...adapters, [channel]: adapter ?? defaults()[channel] };
}

export function channelCapabilities(): ChannelCapabilities[] {
  return (Object.keys(adapters) as MessageChannel[]).map((c) => adapters[c].capabilities());
}

export * from "./types";
export { whatsappLink, mailtoLink, isEmailAddress } from "./links";
export { readInboxEmail, guestMessageText, isGuestMessageSubject, ownText, type InboxEmail, type InboxAttachment } from "./email-inbox";
export { whatsappWebhookProvider, setWhatsappWebhookProvider, type WhatsappWebhookProvider, type WhatsappWebhookBatch } from "./whatsapp";
