import "server-only";
import { SecretDecryptError } from "@/lib/secrets/envelope";

export { decryptBody, decryptGuest, decryptTranslation, encryptTranslation, type GuestIdentity } from "@/lib/secrets/messaging";

/** A value no key can read (rotated away, tampered with) is shown as unreadable; any other error is thrown again. */
export function ignoreDecryptError(e: unknown): void {
  if (!(e instanceof SecretDecryptError)) throw e;
  console.error(`[messaging] ${e.message}`);
}
