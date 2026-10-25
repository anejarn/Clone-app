/**
 * Encryption at rest of the messaging (Lot 8): a conversation's guest identity (name, phone, e-mail), every message's
 * text (and an e-mail's subject), its translation, and the attachments kept in lib/storage. AES-256-GCM with the
 * guide's key ACCESS_CODES_KEY (lib/secrets/access-codes.ts: same keyring, rotation with `pnpm secrets:rotate`,
 * fail-closed in production) and bound to the organization and the row: a value copied onto another conversation,
 * message or organization doesn't decrypt. Generic part: lib/secrets/envelope.ts.
 *
 * guestKey(): a salted SHA-256 of a normalised e-mail address or phone number, used to find the conversation of the
 * next message from the same sender without keeping the value in clear (pseudonymous, not encryption).
 */
import { createHash } from "node:crypto";
import { openBytes, openText, sealBytes, sealText, type Keyring } from "./envelope";
import { keyring } from "./access-codes";

export interface GuestIdentity {
  name: string | null;
  phone: string | null;
  email: string | null;
}

export interface MessageBody {
  text: string;
  /** An e-mail's subject. */
  subject?: string | null;
}

const hint = " (ACCESS_CODES_PREVIOUS_KEYS ?)";
const convAad = (organizationId: string, conversationId: string) => Buffer.from(`sigma:conversation:guest:org=${organizationId}:conv=${conversationId}`, "utf8");
const msgAad = (organizationId: string, messageId: string, what: "body" | "translation" | "attachment") =>
  Buffer.from(`sigma:message:${what}:org=${organizationId}:msg=${messageId}`, "utf8");

export function encryptGuest(g: GuestIdentity, ctx: { organizationId: string; conversationId: string }, ring: Keyring = keyring()): string | null {
  if (!g.name && !g.phone && !g.email) return null;
  return sealText(JSON.stringify({ name: g.name ?? null, phone: g.phone ?? null, email: g.email ?? null }), convAad(ctx.organizationId, ctx.conversationId), ring);
}

export function decryptGuest(envelope: string | null, ctx: { organizationId: string; conversationId: string }, ring: Keyring = keyring()): GuestIdentity {
  if (!envelope) return { name: null, phone: null, email: null };
  const v = JSON.parse(openText(envelope, convAad(ctx.organizationId, ctx.conversationId), ring, hint)) as Partial<GuestIdentity>;
  return { name: v.name ?? null, phone: v.phone ?? null, email: v.email ?? null };
}

export function encryptBody(body: MessageBody, ctx: { organizationId: string; messageId: string }, ring: Keyring = keyring()): string {
  return sealText(JSON.stringify({ text: body.text, ...(body.subject && { subject: body.subject }) }), msgAad(ctx.organizationId, ctx.messageId, "body"), ring);
}

export function decryptBody(envelope: string, ctx: { organizationId: string; messageId: string }, ring: Keyring = keyring()): MessageBody {
  const v = JSON.parse(openText(envelope, msgAad(ctx.organizationId, ctx.messageId, "body"), ring, hint)) as MessageBody;
  return { text: v.text ?? "", subject: v.subject ?? null };
}

export function encryptTranslation(text: string, ctx: { organizationId: string; messageId: string }, ring: Keyring = keyring()): string {
  return sealText(text, msgAad(ctx.organizationId, ctx.messageId, "translation"), ring);
}

export function decryptTranslation(envelope: string, ctx: { organizationId: string; messageId: string }, ring: Keyring = keyring()): string {
  return openText(envelope, msgAad(ctx.organizationId, ctx.messageId, "translation"), ring, hint);
}

export function encryptAttachment(bytes: Uint8Array, ctx: { organizationId: string; messageId: string }, ring: Keyring = keyring()): Uint8Array {
  return sealBytes(bytes, msgAad(ctx.organizationId, ctx.messageId, "attachment"), ring);
}

export function decryptAttachment(sealed: Uint8Array, ctx: { organizationId: string; messageId: string }, ring: Keyring = keyring()): Uint8Array {
  return openBytes(sealed, msgAad(ctx.organizationId, ctx.messageId, "attachment"), ring);
}

/**
 * "email:<sha256>" / "phone:<sha256>" of a normalised address (e-mail lower-cased, phone digits only, at least 8),
 * salted with a purpose and the organization; null without one. The purpose separates the uses: the same address gives
 * different keys for the messaging (« conversation ») and for the list of guests with a problem (« guest-flag »,
 * lib/secrets/guest-flags.ts), and different keys in two organizations.
 */
export function saltedContactKey(purpose: "conversation" | "guest-flag", kind: "email" | "phone", value: string | null | undefined, organizationId: string): string | null {
  if (!value) return null;
  const v = kind === "email" ? value.trim().toLowerCase() : value.replace(/\D/g, "");
  if (!v || (kind === "email" && !v.includes("@")) || (kind === "phone" && v.length < 8)) return null;
  return `${kind}:${createHash("sha256").update(`sigma:${purpose}:${kind}:org=${organizationId}:`).update(v).digest("hex")}`;
}

/** "email:<sha256>" / "phone:<sha256>" of a normalised address, salted with the organization; null without one. */
export function guestKey(kind: "email" | "phone", value: string | null | undefined, organizationId: string): string | null {
  return saltedContactKey("conversation", kind, value, organizationId);
}
