import "server-only";

/**
 * Outgoing notifications (e-mail, WhatsApp), behind one small interface so a provider can be plugged in without
 * touching the callers. E-mail: Brevo (lib/notifications/brevo.ts) when BREVO_API_KEY and EMAIL_FROM are set (its loi
 * 09-08 transfer: docs/CNDP.md). Otherwise the default notifier sends nothing and says so: the back-office then shows
 * the link to copy or share by hand (wa.me, mailto). To add a provider, write a Notifier and return it from
 * createNotifier().
 *
 * NOTIFICATIONS_DRIVER=console (development only) prints messages to the server log instead; never in production,
 * since a message can hold a secret link.
 */

import { brevoFromEnv } from "./brevo";
import type { Channel, DeliveryResult, Notification, Notifier } from "./types";

export type { Channel, DeliveryResult, Notification, Notifier } from "./types";
export { BrevoNotifier } from "./brevo";

/** Whether the current notifier delivers on `channel` (else the team sends by hand). */
export function delivers(channel: Channel, n: Notifier = notifier()): boolean {
  return !!n.channels?.includes(channel);
}

/** The default: no provider configured, nothing is sent. */
export class NoopNotifier implements Notifier {
  readonly name = "none";
  readonly channels: readonly Channel[] = [];
  async send(): Promise<DeliveryResult> {
    return { delivered: false, channel: null };
  }
}

/** Development helper: writes the message to the server log. Not "delivered": nobody received it. */
export class ConsoleNotifier implements Notifier {
  readonly name = "console";
  readonly channels: readonly Channel[] = [];
  async send(n: Notification): Promise<DeliveryResult> {
    console.info(`[notification:${n.kind}] to ${n.to.email ?? n.to.phone ?? "?"} — ${n.subject}\n${n.text}`);
    return { delivered: false, channel: null };
  }
}

export function createNotifier(env: Record<string, string | undefined> = process.env): Notifier {
  if (env.NOTIFICATIONS_DRIVER === "console" && env.NODE_ENV !== "production") return new ConsoleNotifier();
  return brevoFromEnv(env) ?? new NoopNotifier();
}

let current: Notifier | undefined;

export function notifier(): Notifier {
  current ??= createNotifier();
  return current;
}

/** Tests (and a future provider set up at start-up) replace the notifier. */
export function setNotifier(n: Notifier | undefined) {
  current = n;
}
