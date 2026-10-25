import { createHash } from "node:crypto";
import { CONTROL_RE } from "@/lib/server/schemas";

/**
 * The guest's signature of the house rules (règlement intérieur) in the online check-in (Lot 9a), pure. What is kept
 * as evidence:
 * - in clear (no personal data): the exact text shown and signed, its language, its SHA-256 (`rulesHash`, over the
 *   normalized text: line breaks and spaces at line ends don't change it), the instant of the signature;
 * - encrypted with the identity key (online_checkins.signatureEnc): the full name typed by the guest, a salted
 *   SHA-256 of their IP address (never the address itself) and their browser's user agent (cut at 200 characters).
 * The ticked box « J'ai lu et j'accepte… » is required; the name typed is the signature. Wording and probative value
 * to be validated by Sigma's lawyer (electronic signature, loi 53-05).
 */

export const SIGNATURE_LIMITS = { name: 120, userAgent: 200, rulesText: 10_000 };
export const RULES_HASH_VERSION = "sigma-rules-v1";

export function normalizeRulesText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, SIGNATURE_LIMITS.rulesText);
}

/** SHA-256 (hex) of the normalized rules text: what the guest signed. */
export function rulesHash(text: string): string {
  return createHash("sha256").update(`${RULES_HASH_VERSION}\n${normalizeRulesText(text)}`, "utf8").digest("hex");
}

export type SignatureErrorCode = "accept" | "signatureName";
export type SignatureParse = { ok: true; fullName: string } | { ok: false; errors: Partial<Record<"accept" | "fullName", SignatureErrorCode>> };

/** The box ticked and a full name typed (2 to 120 characters, at least two letters, no control character). */
export function parseSignature(values: Record<string, string>): SignatureParse {
  const errors: Partial<Record<"accept" | "fullName", SignatureErrorCode>> = {};
  const accepted = ["on", "1", "true", "yes"].includes((values.accept ?? "").trim().toLowerCase());
  if (!accepted) errors.accept = "accept";
  const fullName = (values.fullName ?? "").replace(/\s+/g, " ").trim();
  if (CONTROL_RE.test(fullName) || fullName.length < 2 || fullName.length > SIGNATURE_LIMITS.name || (fullName.match(/\p{L}/gu) ?? []).length < 2) errors.fullName = "signatureName";
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, fullName };
}

export interface SignatureEvidence {
  fullName: string;
  /** SHA-256 of the client address salted with the stay; null without an address. */
  ipHash: string | null;
  userAgent: string;
  signedAt: string;
}

export function ipHash(bookingId: string, ip: string | null | undefined): string | null {
  const v = ip?.trim();
  return v ? createHash("sha256").update(`sigma-checkin-ip:${bookingId}:${v}`, "utf8").digest("hex") : null;
}

export function signatureEvidence(input: { bookingId: string; fullName: string; ip?: string | null; userAgent?: string | null; signedAt: Date }): SignatureEvidence {
  return {
    fullName: input.fullName,
    ipHash: ipHash(input.bookingId, input.ip),
    userAgent: (input.userAgent ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, SIGNATURE_LIMITS.userAgent),
    signedAt: input.signedAt.toISOString(),
  };
}

/** Whether the rules text in force today is still the one signed. */
export function rulesStillSigned(signedHash: string | null, currentText: string): boolean {
  return !!signedHash && signedHash === rulesHash(currentText);
}
