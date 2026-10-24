import { whatsappNumber } from "../../admin/users";

/**
 * The team's manual routes while no provider is chosen (Lot 8): a wa.me link (WhatsApp opens on the associé's phone
 * with the text prefilled), a mailto: link (their mailbox), or the text to copy into a platform's app. Nothing leaves
 * the server: the associé sends it, then clicks « Marquer envoyé ». Pure.
 */

/** https://wa.me/<digits>?text=…; null without a usable number (a Moroccan 06… / 07… gets 212). */
export function whatsappLink(phone: string | null | undefined, text: string): string | null {
  const n = whatsappNumber(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
}

const EMAIL_RE = /^[^\s@?&#<>"',;:]+@[^\s@?&#<>"',;:]+\.[^\s@?&#<>"',;:]+$/;

export function isEmailAddress(s: string | null | undefined): s is string {
  return !!s && s.length <= 254 && EMAIL_RE.test(s);
}

/** mailto:<address>?subject=…&body=… (RFC 6068: every part percent-encoded, CRLF line breaks); null without an address. */
export function mailtoLink(email: string | null | undefined, subject: string, body: string): string | null {
  if (!isEmailAddress(email)) return null;
  const q = [subject ? `subject=${encodeURIComponent(subject)}` : "", `body=${encodeURIComponent(body.replace(/\r?\n/g, "\r\n"))}`].filter(Boolean).join("&");
  return `mailto:${encodeURIComponent(email).replace(/%40/g, "@")}?${q}`;
}
