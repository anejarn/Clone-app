/**
 * Encryption at rest of the messaging (Lot 8): a conversation's guest identity (name, phone, e-mail), every message's
 * text (and an e-mail's subject), its translation, and the attachments kept in lib/storage. AES-256-GCM with the
 * guide's key ACCESS_CODES_KEY (lib/secrets/access-codes.ts: same keyring, rotation with `pnpm secrets:rotate`,
 * fail-closed in production) and bound to the organization and the row: a value copied onto another conversation,
 * message or organization doesn't decrypt. Generic part: lib/secrets/envelope.ts.
 *
 * guestKey(): a keyed hash (HMAC-SHA-256) of a normalised e-mail address or phone number, used to find the
 * conversation of the next message from the same sender without keeping the value in clear (pseudonymous, not
 * encryption). See contactKey() below for the key, the rotation and the older salted SHA-256 keys.
 */
import { createHash, createHmac, hkdfSync } from "node:crypto";
import { toE164 } from "../phone";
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

// ---------- Contact keys (threading a sender, recognising a flagged guest) ----------

export type ContactPurpose = "conversation" | "guest-flag";
export type ContactKind = "email" | "phone";

/** The normalised form a key is made of: e-mail trimmed and lower-cased, phone in E.164 (lib/phone.ts); else null. */
export function normalizeContact(kind: ContactKind, value: string | null | undefined): string | null {
  if (!value) return null;
  if (kind === "phone") return toE164(value);
  const v = value.trim().toLowerCase();
  return v.includes("@") ? v : null;
}

/**
 * The HMAC key of a purpose in an organization, derived (HKDF-SHA-256) from one key of the guide's keyring
 * (ACCESS_CODES_KEY, lib/secrets/access-codes.ts): no extra secret to manage, and the same fail-closed rule — in
 * production without ACCESS_CODES_KEY the keyring throws (SecretsKeyError) and no key is made. The info label names
 * the purpose and the organization, so the same address gives unrelated keys for the messaging and the list of guests
 * with a problem, and in two organizations; the hash can't be recomputed without the server's key (a phone number has
 * too few possibilities for a plain hash, even salted).
 */
function hmacKey(key: Buffer, purpose: ContactPurpose, organizationId: string): Buffer {
  return Buffer.from(hkdfSync("sha256", key, "sigma-contact-key-v1", `sigma:contact-key:${purpose}:org=${organizationId}`, 32));
}

function hmacContactKey(key: Buffer, purpose: ContactPurpose, kind: ContactKind, normalised: string, organizationId: string): string {
  return `${kind}:${createHmac("sha256", hmacKey(key, purpose, organizationId)).update(`${kind}:${normalised}`).digest("hex")}`;
}

/** The salted SHA-256 key of the first version (before HMAC), over the old normalised form: only to find older rows. */
function legacyContactKey(purpose: ContactPurpose, kind: ContactKind, normalised: string, organizationId: string): string {
  return `${kind}:${createHash("sha256").update(`sigma:${purpose}:${kind}:org=${organizationId}:`).update(normalised).digest("hex")}`;
}

/** The old normalised forms of a value (phone: its digits as typed, and the wa.me digits used by the messaging). */
function legacyForms(kind: ContactKind, value: string): string[] {
  if (kind === "email") {
    const v = value.trim().toLowerCase();
    return v.includes("@") ? [v] : [];
  }
  const forms = [value.replace(/\D/g, ""), toE164(value)?.slice(1) ?? ""].filter((d) => d.length >= 8);
  return [...new Set(forms)];
}

/**
 * "email:<hmac>" / "phone:<hmac>" (64 hex characters, the format the database checks) of a normalised address with the
 * current key; null without a usable address. What is written.
 */
export function contactKey(purpose: ContactPurpose, kind: ContactKind, value: string | null | undefined, organizationId: string, ring: Keyring = keyring()): string | null {
  const v = normalizeContact(kind, value);
  return v ? hmacContactKey(ring.current.key, purpose, kind, v, organizationId) : null;
}

/**
 * Every key a stored row may carry for this address, the current one first: the HMAC with the current key, with each
 * older key of the keyring (ACCESS_CODES_PREVIOUS_KEYS, during a rotation) and the salted SHA-256 of the first version
 * (rows written before the HMAC). What is looked up: a row found under another key than the first is rewritten with
 * it by the caller (« rewrite on match »), and `pnpm secrets:rotate` rewrites the rows it can recompute.
 * Rotation: a new ACCESS_CODES_KEY changes every HMAC; the conversations are recomputed from their encrypted identity,
 * the guest-flag entries from their stay's contact when it still gives the stored key, the others on their next match
 * — as long as the old key stays in ACCESS_CODES_PREVIOUS_KEYS (once it is removed, such an entry no longer matches).
 */
export function contactKeyCandidates(purpose: ContactPurpose, kind: ContactKind, value: string | null | undefined, organizationId: string, ring: Keyring = keyring()): string[] {
  const v = normalizeContact(kind, value);
  if (!v || !value) return [];
  const keys = [hmacContactKey(ring.current.key, purpose, kind, v, organizationId)];
  for (const [id, key] of ring.byId) if (id !== ring.current.id) keys.push(hmacContactKey(key, purpose, kind, v, organizationId));
  for (const f of legacyForms(kind, value)) keys.push(legacyContactKey(purpose, kind, f, organizationId));
  return [...new Set(keys)];
}

/** "email:<hmac>" / "phone:<hmac>" of a sender's address for the messaging (purpose « conversation »); null without one. */
export function guestKey(kind: ContactKind, value: string | null | undefined, organizationId: string, ring: Keyring = keyring()): string | null {
  return contactKey("conversation", kind, value, organizationId, ring);
}

/** The key of a conversation's guest: by e-mail, else by phone; null without either. */
export function identityGuestKey(g: Pick<GuestIdentity, "email" | "phone">, organizationId: string, ring: Keyring = keyring()): string | null {
  return guestKey("email", g.email, organizationId, ring) ?? guestKey("phone", g.phone, organizationId, ring);
}

/** The keys a conversation of this sender may carry, the current one first (contactKeyCandidates). */
export function guestKeyCandidates(kind: ContactKind, value: string | null | undefined, organizationId: string, ring: Keyring = keyring()): string[] {
  return contactKeyCandidates("conversation", kind, value, organizationId, ring);
}
