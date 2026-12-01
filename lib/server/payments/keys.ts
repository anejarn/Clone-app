import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * V2-1: the payer's return / receipt key (random, 256 bits; only its SHA-256 is stored, payments.returnKeyHash) and the
 * balance link e-mailed to a guest (/paiement/solde/<bookingId>?s=…, an HMAC of the booking id with a key derived from
 * BETTER_AUTH_SECRET: it opens the payment of what is due for that stay, nothing else).
 */

export const KEY_RE = /^[A-Za-z0-9_-]{43}$/;

export function newReturnKey(): { key: string; hash: string } {
  const key = randomBytes(32).toString("base64url");
  return { key, hash: hashKey(key) };
}

export function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

export function keyMatches(key: unknown, hash: string): boolean {
  if (typeof key !== "string" || !KEY_RE.test(key)) return false;
  return timingSafeEqual(Buffer.from(hashKey(key), "hex"), Buffer.from(hash, "hex"));
}

function linkKey(): Buffer {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not set");
  return createHmac("sha256", secret).update("sigma.payments.balance-link").digest();
}

export function balanceLinkSignature(bookingId: string): string {
  return createHmac("sha256", linkKey()).update(`balance:${bookingId}`).digest("hex");
}

export function balanceLinkValid(bookingId: string, sig: unknown): boolean {
  if (typeof sig !== "string" || !/^[0-9a-f]{64}$/.test(sig)) return false;
  return timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(balanceLinkSignature(bookingId), "hex"));
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
