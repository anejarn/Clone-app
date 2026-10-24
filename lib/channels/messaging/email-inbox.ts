import type { PlatformSource } from "../../admin/booking-sources";
import { PLATFORM_RULES, stripPrefixes } from "../email/extract";
import { domainOf, header, parseMessage, type MimePart, type ParsedMessage } from "../email/mime";
import { fold } from "../email/text";
import type { ParsedBookingEmail } from "../email/types";

/**
 * Which received e-mails belong in the inbox (Lot 8), pure. The organization's receiving address (Lot 7b) gets the
 * platforms' booking e-mails, but also:
 * - the platforms' notifications of a guest's message (« Nouveau message de … », « New message from … », « Nuevo
 *   mensaje de … », Booking.com « Vous avez reçu un message… »): Lot 7b ignored them; they become inbox messages of the
 *   platform's channel, threaded to the booking by the reservation code (Airbnb HM…, Booking.com number…). The
 *   platforms' own messaging can only be answered in their app (copy the reply) until their official APIs (V3-8);
 * - e-mails written directly to the address by a guest or anyone: a conversation of the sender (EMAIL channel),
 *   answered by e-mail. Automatic mailings (List-Unsubscribe, Precedence: bulk, Auto-Submitted, a spam flag, no-reply
 *   senders, bounces) are left out (null), as are the platforms' other notices (reviews, payouts).
 * A structured reservation notice of an unknown platform (subject « confirmation / modification / annulation » with
 * dates) still goes to « E-mails à traiter » (Lot 7b), not to the inbox.
 */

export const MAX_INBOX_TEXT = 8000;
export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const ATTACHMENT_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

export interface InboxAttachment {
  filename: string;
  contentType: string;
  bytes: Uint8Array;
}

export type InboxEmail =
  | { kind: "PLATFORM_MESSAGE"; platform: PlatformSource; code: string | null; guestName: string | null; subject: string; text: string }
  | { kind: "DIRECT"; fromName: string | null; fromAddress: string; subject: string; text: string; attachments: InboxAttachment[] };

// Subjects of the platforms' guest-message notifications (folded: lower case, no accents).
const MESSAGE_SUBJECTS: readonly RegExp[] = [
  /^(?:re:\s*)?(?:nouveau |new |nuevo )?(?:message|mensaje|messages)\s+(?:de|from|del|d')\s*(.+?)\s*$/,
  /^(.+?)\s+(?:vous a envoye un message|vous a ecrit|sent you a message|has sent you a message|te ha enviado un mensaje|le ha enviado un mensaje)\b/,
  /(?:vous avez recu un (?:nouveau )?message|you have (?:received )?a new message|you received a new message|tiene un nuevo mensaje|has recibido un (?:nuevo )?mensaje|nouveau message (?:d'un|du) (?:voyageur|client)|new (?:guest )?message|message from (?:a |your )?guest|mensaje (?:de un|del) huesped)/,
];

/** The guest's name of a « Nouveau message de Camille » subject; null when the subject names nobody. */
function nameFromSubject(subject: string): string | null {
  const s = subject.replace(/\s+/g, " ").trim();
  const m =
    /^(?:re:\s*)?(?:nouveau |new |nuevo )?(?:message|mensaje|messages)\s+(?:de|from|del|d')\s*([^,:;|()[\]0-9]{2,60}?)(?:\s+(?:au sujet|à propos|about|regarding|sobre|concernant|pour|for)\b.*)?\s*$/i.exec(s) ??
    /^([^,:;|()[\]0-9]{2,60}?)\s+(?:vous a envoyé un message|vous a écrit|sent you a message|has sent you a message|te ha enviado un mensaje|le ha enviado un mensaje)\b/i.exec(s);
  const name = m?.[1]?.trim();
  if (!name || /^(?:un|a|une|votre|your|su|tu|guest|voyageur|client|huésped|cliente)\b/i.test(name)) return null;
  return name;
}

export function isGuestMessageSubject(subject: string): boolean {
  const s = fold(stripPrefixes(subject)).replace(/\s+/g, " ").trim();
  return MESSAGE_SUBJECTS.some((re) => re.test(s));
}

const FOOTER_RE = /^(?:r[ée]pondre|reply|responder|pour r[ée]pondre|to reply|para responder|ne r[ée]pondez pas|do not reply|no respondas|envoyer un message|send a message|view (?:the )?message|voir le message|ver (?:el )?mensaje|open (?:the )?(?:app|conversation)|ouvrir (?:l'application|la conversation)|abrir la app|r[ée]pondez (?:dans|sur) l'application|reply (?:in|on) the app|responde en la app)\b/i;
const WROTE_RE = /(?:a [ée]crit|wrote|escribi[óo]|says|dit|dice)\s*:\s*$/i;

/** The guest's words in a platform's notification: a quoted block, else what follows « X a écrit : », else the text. */
export function guestMessageText(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const quoted = /(?:^|\n)\s*[«"“]\s*([\s\S]+?)\s*[»"”]\s*(?:\n|$)/.exec(text);
  if (quoted && quoted[1].trim().length >= 1) return quoted[1].trim().slice(0, MAX_INBOX_TEXT);
  const start = lines.findIndex((l) => WROTE_RE.test(l.trim()));
  const body = start >= 0 ? lines.slice(start + 1) : lines;
  const out: string[] = [];
  for (const l of body) {
    if (FOOTER_RE.test(l.trim())) break;
    out.push(l);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_INBOX_TEXT);
}

const REPLY_HEADER_RE = /^(?:le .{4,80}a [ée]crit\s*:|on .{4,120}wrote:|el .{4,80}escribi[óo]\s*:|-{2,}\s*(?:original message|message d'origine|mensaje original)\s*-{2,}|_{5,}|de\s*:\s*.+@.+|from\s*:\s*.+@.+)\s*$/i;

/** A direct e-mail's own text: quoted replies (« > » lines, « Le … a écrit : » and what follows) left out. */
export function ownText(text: string): string {
  const out: string[] = [];
  for (const l of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (REPLY_HEADER_RE.test(l.trim())) break;
    if (/^\s*>/.test(l)) continue;
    out.push(l);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_INBOX_TEXT);
}

/** Automatic mailings, bounces, spam: never a conversation. */
export function isAutomated(msg: ParsedMessage): boolean {
  const h = msg.headers;
  if (header(h, "list-unsubscribe") || header(h, "list-id")) return true;
  if (/^(?:bulk|list|junk)$/i.test((header(h, "precedence") ?? "").trim())) return true;
  const auto = (header(h, "auto-submitted") ?? "").trim().toLowerCase();
  if (auto && auto !== "no") return true;
  if (/^yes\b/i.test((header(h, "x-spam-flag") ?? "").trim())) return true;
  const from = (msg.from?.address ?? "").toLowerCase();
  return !from || /^(?:no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounces?)([+.@-]|$)/.test(from);
}

function attachmentsOf(root: MimePart): InboxAttachment[] {
  const out: InboxAttachment[] = [];
  const walk = (p: MimePart) => {
    if (out.length >= MAX_ATTACHMENTS) return;
    if (p.parts.length) {
      for (const c of p.parts) walk(c);
      return;
    }
    if (!p.filename || !ATTACHMENT_TYPES.has(p.contentType) || p.body.byteLength === 0 || p.body.byteLength > MAX_ATTACHMENT_BYTES) return;
    out.push({ filename: p.filename.replace(/[\\/\0\r\n]/g, "_").slice(0, 120), contentType: p.contentType, bytes: p.body });
  };
  walk(root);
  return out;
}

/**
 * What the inbox makes of a received e-mail, or null when it isn't for the inbox (a booking e-mail, an automatic
 * mailing, a platform notice that isn't a guest's message). `parsed`: the booking reader's view of the same message.
 */
export function readInboxEmail(raw: Uint8Array | string, parsed: ParsedBookingEmail): InboxEmail | null {
  if (parsed.platform) {
    if (parsed.kind !== "UNKNOWN" || !isGuestMessageSubject(parsed.subject)) return null;
    const outer = parseMessage(raw);
    const msg = outer.attached.find((m) => domainOf(m.from?.address)) ?? outer;
    const text = guestMessageText(msg.text || msg.htmlText);
    const rules = PLATFORM_RULES.find((r) => r.source === parsed.platform)!;
    return {
      kind: "PLATFORM_MESSAGE",
      platform: parsed.platform,
      code: parsed.code ?? rules.code(parsed.subject, msg.text),
      guestName: nameFromSubject(parsed.subject),
      subject: parsed.subject,
      text: text || parsed.excerpt.slice(0, 2000),
    };
  }
  // A reservation notice of a platform Sigma doesn't know: « E-mails à traiter » (Lot 7b).
  if (parsed.kind !== "UNKNOWN" && (parsed.checkIn || parsed.checkOut)) return null;
  if (parsed.forwarded && parsed.bookingLike) return null;
  const msg = parseMessage(raw);
  if (isAutomated(msg) || !msg.from?.address) return null;
  const text = ownText(msg.text || msg.htmlText);
  const attachments = attachmentsOf(msg.root);
  if (!text && !attachments.length) return null;
  return { kind: "DIRECT", fromName: msg.from.name?.slice(0, 120) ?? null, fromAddress: msg.from.address.toLowerCase().slice(0, 254), subject: stripPrefixes(msg.subject).slice(0, 300), text, attachments };
}
