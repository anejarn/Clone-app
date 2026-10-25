/**
 * The internal list of guests with a problem (Lot 9c): the entry's note is encrypted at rest (AES-256-GCM with the
 * guide's key ACCESS_CODES_KEY, lib/secrets/access-codes.ts: same keyring, rotation with `pnpm secrets:rotate`,
 * fail-closed in production), bound to the organization and the entry: a note copied onto another entry or
 * organization doesn't decrypt. The guest is recognised on later bookings by salted SHA-256 keys of the normalised
 * e-mail and phone (saltedContactKey, purpose « guest-flag »): pseudonymous, never the values.
 */
import { openText, sealText, type Keyring } from "./envelope";
import { keyring } from "./access-codes";
import { saltedContactKey } from "./messaging";

const aad = (organizationId: string, flagId: string) => Buffer.from(`sigma:guest-flag:note:org=${organizationId}:flag=${flagId}`, "utf8");

export function encryptFlagNote(note: string, ctx: { organizationId: string; flagId: string }, ring: Keyring = keyring()): string {
  return sealText(note, aad(ctx.organizationId, ctx.flagId), ring);
}

export function decryptFlagNote(envelope: string, ctx: { organizationId: string; flagId: string }, ring: Keyring = keyring()): string {
  return openText(envelope, aad(ctx.organizationId, ctx.flagId), ring, " (ACCESS_CODES_PREVIOUS_KEYS ?)");
}

/** The keys a guest is recognised by in an organization: from an e-mail and a phone (either may be missing). */
export function guestFlagKeys(contact: { email?: string | null; phone?: string | null }, organizationId: string): { emailKey: string | null; phoneKey: string | null } {
  return { emailKey: saltedContactKey("guest-flag", "email", contact.email, organizationId), phoneKey: saltedContactKey("guest-flag", "phone", contact.phone, organizationId) };
}
