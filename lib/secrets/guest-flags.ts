/**
 * The internal list of guests with a problem (Lot 9c): the entry's note is encrypted at rest (AES-256-GCM with the
 * guide's key ACCESS_CODES_KEY, lib/secrets/access-codes.ts: same keyring, rotation with `pnpm secrets:rotate`,
 * fail-closed in production), bound to the organization and the entry: a note copied onto another entry or
 * organization doesn't decrypt. The guest is recognised on later bookings by keyed hashes (HMAC-SHA-256, contactKey,
 * purpose « guest-flag », lib/secrets/messaging.ts) of the normalised e-mail and phone: pseudonymous, never the values.
 * Entries written before the HMAC carry a salted SHA-256: guestFlagKeyCandidates() finds them too, and the caller
 * rewrites them with the current key when they match (the clear e-mail and phone aren't stored to recompute them).
 */
import { openText, sealText, type Keyring } from "./envelope";
import { keyring } from "./access-codes";
import { contactKey, contactKeyCandidates } from "./messaging";

const aad = (organizationId: string, flagId: string) => Buffer.from(`sigma:guest-flag:note:org=${organizationId}:flag=${flagId}`, "utf8");

export function encryptFlagNote(note: string, ctx: { organizationId: string; flagId: string }, ring: Keyring = keyring()): string {
  return sealText(note, aad(ctx.organizationId, ctx.flagId), ring);
}

export function decryptFlagNote(envelope: string, ctx: { organizationId: string; flagId: string }, ring: Keyring = keyring()): string {
  return openText(envelope, aad(ctx.organizationId, ctx.flagId), ring, " (ACCESS_CODES_PREVIOUS_KEYS ?)");
}

/** The keys a guest is recognised by in an organization (written): from an e-mail and a phone (either may be missing). */
export function guestFlagKeys(contact: { email?: string | null; phone?: string | null }, organizationId: string, ring: Keyring = keyring()): { emailKey: string | null; phoneKey: string | null } {
  return { emailKey: contactKey("guest-flag", "email", contact.email, organizationId, ring), phoneKey: contactKey("guest-flag", "phone", contact.phone, organizationId, ring) };
}

/** Every key an entry of this guest may carry (looked up), the current one first: contactKeyCandidates. */
export function guestFlagKeyCandidates(contact: { email?: string | null; phone?: string | null }, organizationId: string, ring: Keyring = keyring()): { emailKeys: string[]; phoneKeys: string[] } {
  return { emailKeys: contactKeyCandidates("guest-flag", "email", contact.email, organizationId, ring), phoneKeys: contactKeyCandidates("guest-flag", "phone", contact.phone, organizationId, ring) };
}
