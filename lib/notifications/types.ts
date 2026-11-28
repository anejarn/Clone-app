/** The notifications' types (lib/notifications/index.ts), apart so that the providers' adapters can import them. */

export type Channel = "email" | "whatsapp";

export interface Notification {
  /** What the message is about, for logs and templates, e.g. "invitation". */
  kind: string;
  to: { email?: string | null; phone?: string | null; name?: string | null };
  subject: string;
  text: string;
  /** Preferred channels, in order; a notifier uses the first it supports and has an address for. */
  channels?: readonly Channel[];
}

export interface DeliveryResult {
  /** True once a provider accepted the message. */
  delivered: boolean;
  channel: Channel | null;
}

export interface Notifier {
  readonly name: string;
  /**
   * The channels this notifier really delivers (Lot 8: the Messagerie shows which channel would deliver a message and
   * offers the manual links — wa.me, mailto — for the others). Empty or missing: none.
   */
  readonly channels?: readonly Channel[];
  send(notification: Notification): Promise<DeliveryResult>;
}
