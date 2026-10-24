import type { MessageChannel } from "../../generated/prisma/enums";

/**
 * Messaging channels (Lot 8): one adapter per channel, behind one interface, so that a provider (a WhatsApp Business
 * provider, an e-mail service) or a platform's official API (Airbnb, Booking.com: V3-8) is plugged in without
 * touching the inbox. No provider is chosen yet — the associés' choice, with its loi 09-08 transfer question —: every
 * adapter then answers MANUAL and the back-office offers the team's own way out (wa.me link, mailto: link, text to
 * copy into the platform's app). See lib/channels/messaging/index.ts.
 */

export type { MessageChannel };

/** How the team sends a message by hand when no provider delivers it. */
export type ManualRoute = "whatsapp" | "email" | "copy";

export interface ChannelCapabilities {
  channel: MessageChannel;
  /** A provider delivers what is sent on this channel. */
  canSend: boolean;
  /** Messages of this channel reach the inbox (e-mail webhook, WhatsApp webhook, platforms' notification e-mails). */
  canReceive: boolean;
  /** The team's manual route when canSend is false; null for internal notes. */
  manual: ManualRoute | null;
  /** The provider's name, null when none. */
  provider: string | null;
  /** One French sentence for the back-office: who would deliver the message. */
  status: string;
}

export interface Recipient {
  name: string | null;
  phone: string | null;
  email: string | null;
}

export interface OutboundMessage {
  organizationId: string;
  /** For logs and providers' templates: "reply", "auto:BEFORE_ARRIVAL_1D"… */
  kind: string;
  to: Recipient;
  subject: string;
  text: string;
}

export type SendResult =
  | { status: "SENT"; provider: string; externalId?: string | null }
  | { status: "MANUAL"; reason: "NO_PROVIDER" | "NO_ADDRESS" | "PLATFORM_API_REQUIRED" | "INTERNAL" }
  | { status: "FAILED"; provider: string; error: string };

/** A message received from a provider's webhook (WhatsApp) or read from an e-mail, before it is threaded. */
export interface InboundMessage {
  channel: MessageChannel;
  /** The provider's id (WhatsApp message id, e-mail Message-ID hash): one message per (organization, channel, id). */
  externalId: string;
  from: Recipient;
  text: string;
  subject?: string | null;
  receivedAt: Date;
  /** The platform's reservation code it is about (platform messages). */
  platformRef?: string | null;
}

export interface MessagingAdapter {
  readonly channel: MessageChannel;
  capabilities(): ChannelCapabilities;
  /** Hands a message to the provider; MANUAL when none can deliver it (the team sends it by hand). */
  send(message: OutboundMessage): Promise<SendResult>;
}
