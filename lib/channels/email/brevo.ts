/**
 * Brevo « Inbound parsing » (lot 7b, docs/DEPLOIEMENT.md): Brevo receives the e-mails of a domain whose MX points to it
 * and posts them to a webhook as JSON, already parsed: { items: [{ MessageId, InReplyTo, From: { Name, Address },
 * To: [...], Subject, SentAtDate, RawTextBody, RawHtmlBody, ... }] }. The booking e-mail flow (ingestInboundEmail)
 * reads raw messages, so each item is written back as a MIME message (UTF-8, base64 parts): the parser, the
 * duplicate check (Message-ID) and the rest are the same as for any other receiving service. Attachments are not
 * downloaded (the platforms' booking e-mails carry everything in the body).
 */

export interface BrevoAddress {
  Name?: string | null;
  Address?: string | null;
}

export interface BrevoInboundItem {
  MessageId?: string | null;
  InReplyTo?: string | null;
  From?: BrevoAddress | null;
  To?: BrevoAddress[] | null;
  Cc?: BrevoAddress[] | null;
  ReplyTo?: BrevoAddress | null;
  Subject?: string | null;
  SentAtDate?: string | null;
  RawTextBody?: string | null;
  RawHtmlBody?: string | null;
  ExtractedMarkdownMessage?: string | null;
}

export class BrevoPayloadError extends Error {}

/** Max items per webhook call (Brevo sends a few at a time). */
export const MAX_BREVO_ITEMS = 50;

/** No CR/LF in a header value (header injection), at most 998 characters. */
const clean = (s: string) => s.replace(/[\r\n\0]+/g, " ").trim().slice(0, 900);
const isAscii = (s: string) => /^[\x20-\x7e]*$/.test(s);
const encodeWord = (s: string) => (isAscii(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);

function address(a: BrevoAddress | null | undefined): string | null {
  const email = typeof a?.Address === "string" ? clean(a.Address) : "";
  if (!email || !/^[^\s<>@]+@[^\s<>@]+$/.test(email)) return null;
  const name = typeof a?.Name === "string" ? clean(a.Name).replace(/"/g, "'") : "";
  return name ? `"${encodeWord(name)}" <${email}>` : `<${email}>`;
}

function addresses(list: BrevoAddress[] | null | undefined): string | null {
  const out = (Array.isArray(list) ? list : []).map(address).filter((a): a is string => !!a);
  return out.length ? out.join(", ") : null;
}

function base64Lines(s: string): string {
  return (Buffer.from(s, "utf8").toString("base64").match(/.{1,76}/g) ?? []).join("\r\n");
}

function messageId(id: string | null | undefined): string | null {
  if (typeof id !== "string" || !id.trim()) return null;
  const v = clean(id);
  return v.startsWith("<") ? v : `<${v}>`;
}

/** One Brevo item → a raw MIME message (bytes), for ingestInboundEmail. */
export function brevoItemToMime(item: BrevoInboundItem, now = new Date()): Uint8Array {
  const text = typeof item.RawTextBody === "string" && item.RawTextBody ? item.RawTextBody : typeof item.ExtractedMarkdownMessage === "string" ? item.ExtractedMarkdownMessage : "";
  const html = typeof item.RawHtmlBody === "string" ? item.RawHtmlBody : "";
  const date = typeof item.SentAtDate === "string" && !Number.isNaN(Date.parse(item.SentAtDate)) ? clean(item.SentAtDate) : now.toUTCString();
  const headers: string[] = ["MIME-Version: 1.0", `Date: ${date}`];
  const from = address(item.From);
  if (from) headers.push(`From: ${from}`);
  const to = addresses(item.To);
  if (to) headers.push(`To: ${to}`);
  const cc = addresses(item.Cc);
  if (cc) headers.push(`Cc: ${cc}`);
  const replyTo = address(item.ReplyTo);
  if (replyTo) headers.push(`Reply-To: ${replyTo}`);
  headers.push(`Subject: ${encodeWord(clean(typeof item.Subject === "string" ? item.Subject : ""))}`);
  const id = messageId(item.MessageId);
  if (id) headers.push(`Message-ID: ${id}`);
  const inReplyTo = messageId(item.InReplyTo);
  if (inReplyTo) headers.push(`In-Reply-To: ${inReplyTo}`);
  const part = (type: string, body: string) => `Content-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${base64Lines(body)}\r\n`;
  let body: string;
  if (text && html) {
    const boundary = `sigma-brevo-${Buffer.from(id ?? date).toString("hex").slice(0, 24)}`;
    headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
    body = `--${boundary}\r\n${part("text/plain", text)}--${boundary}\r\n${part("text/html", html)}--${boundary}--\r\n`;
  } else {
    const [type, content] = html && !text ? ["text/html", html] : ["text/plain", text];
    headers.push(`Content-Type: ${type}; charset=UTF-8`, "Content-Transfer-Encoding: base64");
    body = `${base64Lines(content)}\r\n`;
  }
  return new TextEncoder().encode(`${headers.join("\r\n")}\r\n\r\n${body}`);
}

/** The items of a Brevo webhook body (parsed JSON). Throws BrevoPayloadError when it isn't one. */
export function brevoItems(json: unknown): BrevoInboundItem[] {
  const items = (json as { items?: unknown } | null)?.items;
  if (!Array.isArray(items) || !items.length) throw new BrevoPayloadError("items : au moins un message est attendu.");
  if (items.length > MAX_BREVO_ITEMS) throw new BrevoPayloadError(`items : ${MAX_BREVO_ITEMS} messages au plus.`);
  if (items.some((i) => !i || typeof i !== "object")) throw new BrevoPayloadError("items : message invalide.");
  return items as BrevoInboundItem[];
}
