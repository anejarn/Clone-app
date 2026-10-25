import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { whatsappNumber } from "@/lib/admin/users";
import { toE164 } from "@/lib/phone";
import { keyringFromEnv, SecretsKeyError } from "@/lib/secrets/access-codes";
import { guestFlagKeyCandidates, guestFlagKeys } from "@/lib/secrets/guest-flags";
import { contactKey, contactKeyCandidates, guestKey, guestKeyCandidates, identityGuestKey, normalizeContact } from "@/lib/secrets/messaging";

/**
 * Keyed hashes of a guest's e-mail and phone (lib/secrets/messaging.ts): HMAC-SHA-256 with a key derived from
 * ACCESS_CODES_KEY per purpose and organization, the older keys still found, and phone numbers normalised to E.164
 * (lib/phone.ts) so a number typed two ways gives one key.
 */

const KEY_A = randomBytes(32).toString("base64");
const KEY_B = randomBytes(32).toString("base64");
const ringA = keyringFromEnv({ ACCESS_CODES_KEY: KEY_A, NODE_ENV: "production" });
// After a rotation: B is the current key, A still accepted.
const ringBA = keyringFromEnv({ ACCESS_CODES_KEY: KEY_B, ACCESS_CODES_PREVIOUS_KEYS: KEY_A, NODE_ENV: "production" });
const ringB = keyringFromEnv({ ACCESS_CODES_KEY: KEY_B, NODE_ENV: "production" });
const org = "org_sigma";
const legacy = (purpose: string, kind: string, v: string, o = org) => `${kind}:${createHash("sha256").update(`sigma:${purpose}:${kind}:org=${o}:`).update(v).digest("hex")}`;

describe("phone numbers to E.164", () => {
  it("international prefixes: « + », « 00 » and a « (0) » trunk prefix", () => {
    for (const s of ["+33 6 12 34 56 78", "0033 6 12 34 56 78", "+33 (0)6 12 34 56 78", "+33.6.12.34.56.78", "33612345678"]) expect(toE164(s), s).toBe("+33612345678");
  });

  it("a national number with one leading 0 gets the default country code (212 for Sigma), or the one given", () => {
    for (const s of ["06 12 34 56 78", "0612345678", "+212 6 12 34 56 78", "00212612345678", "212612345678"]) expect(toE164(s), s).toBe("+212612345678");
    expect(toE164("07.12.34.56.78")).toBe("+212712345678");
    expect(toE164("05 24 00 00 00")).toBe("+212524000000");
    expect(toE164("06 12 34 56 78", "33")).toBe("+33612345678");
    expect(toE164("06 12 34 56 78", "+34")).toBe("+34612345678");
  });

  it("refuses what can't be a number", () => {
    for (const s of ["", null, undefined, "12", "+0612", "abc", "+1234567890123456"]) expect(toE164(s), String(s)).toBeNull();
  });

  it("wa.me keeps its digits form", () => {
    expect(whatsappNumber("0033 6 12 34 56 78")).toBe("33612345678");
    expect(whatsappNumber("06 12 34 56 78")).toBe("212612345678");
  });
});

describe("contact keys", () => {
  it("HMAC with the database's format; the same number typed differently gives the same key", () => {
    const k = contactKey("conversation", "phone", "+212 6 12 34 56 78", org, ringA);
    expect(k).toMatch(/^phone:[0-9a-f]{64}$/);
    for (const s of ["0612345678", "00212 612 345 678", "212612345678"]) expect(contactKey("conversation", "phone", s, org, ringA), s).toBe(k);
    expect(contactKey("conversation", "phone", "+33 6 12 34 56 78", org, ringA)).toBe(contactKey("conversation", "phone", "0033612345678", org, ringA));
    expect(contactKey("conversation", "email", " Ana@Example.TEST ", org, ringA)).toBe(contactKey("conversation", "email", "ana@example.test", org, ringA));
    expect(normalizeContact("email", "pas-une-adresse")).toBeNull();
    expect(contactKey("guest-flag", "phone", "123", org, ringA)).toBeNull();
  });

  it("differs by purpose, by organization, by kind and by key; can't be recomputed without the key", () => {
    const base = contactKey("conversation", "email", "ana@example.test", org, ringA);
    expect(contactKey("guest-flag", "email", "ana@example.test", org, ringA)).not.toBe(base);
    expect(contactKey("conversation", "email", "ana@example.test", "org_other", ringA)).not.toBe(base);
    expect(contactKey("conversation", "email", "ana@example.test", org, ringB)).not.toBe(base);
    // Not the salted SHA-256 of the first version (anyone could compute that one for every phone number).
    expect(base).not.toBe(legacy("conversation", "email", "ana@example.test"));
    expect(guestKey("email", "ana@example.test", org, ringA)).toBe(base);
    expect(guestFlagKeys({ email: "ana@example.test" }, org, ringA).emailKey).toBe(contactKey("guest-flag", "email", "ana@example.test", org, ringA));
  });

  it("the conversation's key: by e-mail, else by phone", () => {
    expect(identityGuestKey({ email: "ana@example.test", phone: "0612345678" }, org, ringA)).toBe(guestKey("email", "ana@example.test", org, ringA));
    expect(identityGuestKey({ email: null, phone: "0612345678" }, org, ringA)).toBe(guestKey("phone", "+212612345678", org, ringA));
    expect(identityGuestKey({ email: null, phone: null }, org, ringA)).toBeNull();
  });

  it("candidates: the current key first, then the previous keys of the keyring, then the first version's salted SHA-256", () => {
    const c = contactKeyCandidates("guest-flag", "phone", "+34 611 000 314", org, ringBA);
    expect(c[0]).toBe(contactKey("guest-flag", "phone", "+34 611 000 314", org, ringB));
    expect(c).toContain(contactKey("guest-flag", "phone", "+34 611 000 314", org, ringA));
    // The first version hashed the digits as typed (guest flags) or the wa.me digits (messaging): both are found.
    expect(c).toContain(legacy("guest-flag", "phone", "34611000314"));
    expect(contactKeyCandidates("guest-flag", "phone", "0034 611 000 314", org, ringBA)).toContain(legacy("guest-flag", "phone", "0034611000314"));
    expect(guestKeyCandidates("phone", "06 12 34 56 78", org, ringA)).toEqual(expect.arrayContaining([legacy("conversation", "phone", "212612345678"), legacy("conversation", "phone", "0612345678")]));
    expect(guestFlagKeyCandidates({ email: "ana@example.test" }, org, ringA).emailKeys).toEqual([contactKey("guest-flag", "email", "ana@example.test", org, ringA), legacy("guest-flag", "email", "ana@example.test")]);
    // Once the old key is dropped from ACCESS_CODES_PREVIOUS_KEYS, its HMACs are no longer candidates (documented in rotate-secrets).
    expect(contactKeyCandidates("guest-flag", "phone", "+34 611 000 314", org, ringB)).not.toContain(contactKey("guest-flag", "phone", "+34 611 000 314", org, ringA));
    expect(contactKeyCandidates("guest-flag", "phone", null, org, ringA)).toEqual([]);
  });

  it("fails closed in production without ACCESS_CODES_KEY (the keyring throws, no key is made)", () => {
    expect(() => contactKey("conversation", "email", "ana@example.test", org, keyringFromEnv({ NODE_ENV: "production" }))).toThrow(SecretsKeyError);
  });
});
