import type { Channel, DeliveryResult, Notification, Notifier } from "./types";

/**
 * Brevo (ex-Sendinblue, France) transactional e-mail: POST https://api.brevo.com/v3/smtp/email with the account's API
 * key (header api-key). Used when BREVO_API_KEY and EMAIL_FROM are set (lib/notifications/index.ts); e-mail only.
 * A transfer of personal data out of Morocco (to the EU): docs/CNDP.md. The message's text is never logged.
 */

export const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface BrevoConfig {
  apiKey: string;
  from: { email: string; name?: string };
  replyTo?: string;
  /** Tests inject a fake; default: the runtime's fetch. */
  fetch?: FetchLike;
  timeoutMs?: number;
}

export class BrevoNotifier implements Notifier {
  readonly name = "brevo";
  readonly channels: readonly Channel[] = ["email"];
  constructor(private readonly config: BrevoConfig) {}

  async send(n: Notification): Promise<DeliveryResult> {
    const wants = n.channels ?? ["email"];
    if (!wants.includes("email") || !n.to.email) return { delivered: false, channel: null };
    const body = {
      sender: { email: this.config.from.email, ...(this.config.from.name && { name: this.config.from.name }) },
      to: [{ email: n.to.email, ...(n.to.name && { name: n.to.name }) }],
      ...(this.config.replyTo && { replyTo: { email: this.config.replyTo } }),
      subject: n.subject,
      textContent: n.text,
      tags: [n.kind.slice(0, 50)],
      ...(n.attachments?.length && { attachment: n.attachments.map((a) => ({ name: a.name, content: Buffer.from(a.bytes).toString("base64") })) }),
    };
    const f = this.config.fetch ?? (fetch as unknown as FetchLike);
    try {
      const res = await f(BREVO_API_URL, {
        method: "POST",
        headers: { "api-key": this.config.apiKey, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.config.timeoutMs ?? 10_000),
      });
      if (!res.ok) {
        // The status only: Brevo's error body can echo the recipient.
        console.error(`[notifications:brevo] ${n.kind}: HTTP ${res.status}`);
        return { delivered: false, channel: null };
      }
      return { delivered: true, channel: "email" };
    } catch (e) {
      console.error(`[notifications:brevo] ${n.kind}: ${(e as Error).name}`);
      return { delivered: false, channel: null };
    }
  }
}

/** The Brevo notifier from the environment, or null when it isn't configured. */
export function brevoFromEnv(env: Record<string, string | undefined>, fetchImpl?: FetchLike): BrevoNotifier | null {
  const apiKey = env.BREVO_API_KEY?.trim();
  const email = env.EMAIL_FROM?.trim();
  if (!apiKey || !email) return null;
  return new BrevoNotifier({ apiKey, from: { email, name: env.EMAIL_FROM_NAME?.trim() || undefined }, replyTo: env.EMAIL_REPLY_TO?.trim() || undefined, fetch: fetchImpl });
}
