/**
 * Re-encrypts every welcome-guide secret (access codes, Wi-Fi passwords, guide link tokens), the iCal feeds'
 * export tokens and import URLs (Lot 7), the booking e-mail webhook tokens and the stored booking e-mails (Lot 7b) with
 * the current
 * ACCESS_CODES_KEY (with the messaging and, Lot 9c, the notes of the list of guests with a problem), and every traveller's identity fiche and document scan (Lot 5) with the current IDENTITY_DOCS_KEY
 * (`pnpm secrets:rotate`). Rotation: set the new key in ACCESS_CODES_KEY / IDENTITY_DOCS_KEY, the old one in
 * ACCESS_CODES_PREVIOUS_KEYS / IDENTITY_DOCS_PREVIOUS_KEYS, restart the app, run this, then remove the old key.
 * Idempotent; values already on the current key are left alone. A value no key can read is reported and left as it
 * is. A re-encrypted scan is written under a new storage key (the key is bound to the file), then the old one goes.
 * Runs with the react-server condition (package.json) to use the app's file store.
 *
 * Contact keys (HMAC-SHA-256 derived from ACCESS_CODES_KEY, lib/secrets/messaging.ts): also recomputed here, after a
 * rotation and once after the switch from the salted SHA-256 keys of the first version — every conversation's key from
 * its encrypted identity; every guest-flag entry's keys from its stay's e-mail and phone when they still give the stored
 * key (old HMAC or SHA-256). Entries that can't be checked that way (stay deleted, contact changed) are counted: the
 * app still finds them through the older keys (while the old key stays in ACCESS_CODES_PREVIOUS_KEYS) and rewrites
 * them on their next match.
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../lib/generated/prisma/client";
import { keyringFromEnv, needsRotation, rotateSecret, type SecretContext } from "../lib/secrets/access-codes";
import { signatureContext } from "../lib/checkin/crypto";
import { decryptDocument, decryptIdentity, documentNeedsRotation, encryptDocument, encryptIdentity, identityKeyringFromEnv, identityNeedsRotation } from "../lib/secrets/identity";
import { fileStorage } from "../lib/storage";
import { bytesKeyId, envelopeKeyId } from "../lib/secrets/envelope";
import { decryptEmailDetails, decryptRawEmail, encryptEmailDetails, encryptRawEmail } from "../lib/secrets/inbound-email";
import { decryptBody, decryptGuest, decryptTranslation, encryptBody, encryptGuest, encryptTranslation, identityGuestKey } from "../lib/secrets/messaging";
import { decryptFlagNote, encryptFlagNote, guestFlagKeyCandidates } from "../lib/secrets/guest-flags";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const ring = keyringFromEnv();
const identityRing = identityKeyringFromEnv();

let rotated = 0;
let failed = 0;
let rehashed = 0;
let unverified = 0;
function rotate(envelope: string, ctx: SecretContext, what: string): string | null {
  if (!needsRotation(envelope, ring)) return null;
  try {
    rotated += 1;
    return rotateSecret(envelope, ctx, ring);
  } catch (e) {
    rotated -= 1;
    failed += 1;
    console.error(`${what}: ${(e as Error).message}`);
    return null;
  }
}

async function main() {
  for (const c of await prisma.guideAccessCode.findMany({ select: { id: true, organizationId: true, listingId: true, valueEnc: true } })) {
    const v = rotate(c.valueEnc, { organizationId: c.organizationId, listingId: c.listingId, purpose: "access-code" }, `code ${c.id}`);
    if (v) await prisma.guideAccessCode.update({ where: { id: c.id }, data: { valueEnc: v } });
  }
  for (const g of await prisma.listingGuide.findMany({ where: { wifiPasswordEnc: { not: null } }, select: { listingId: true, organizationId: true, wifiPasswordEnc: true } })) {
    const v = rotate(g.wifiPasswordEnc!, { organizationId: g.organizationId, listingId: g.listingId, purpose: "wifi" }, `wifi ${g.listingId}`);
    if (v) await prisma.listingGuide.update({ where: { listingId: g.listingId }, data: { wifiPasswordEnc: v } });
  }
  for (const l of await prisma.guideLink.findMany({ select: { bookingId: true, organizationId: true, tokenEnc: true } })) {
    const v = rotate(l.tokenEnc, { organizationId: l.organizationId, bookingId: l.bookingId, purpose: "guide-token" }, `link ${l.bookingId}`);
    if (v) await prisma.guideLink.update({ where: { bookingId: l.bookingId }, data: { tokenEnc: v } });
  }
  // iCal feeds (Lot 7): export tokens and import URLs.
  for (const f of await prisma.channelFeed.findMany({ select: { id: true, organizationId: true, listingId: true, source: true, exportTokenEnc: true, importUrlEnc: true } })) {
    const t = rotate(f.exportTokenEnc, { organizationId: f.organizationId, listingId: f.listingId, purpose: "ical-export-token", scope: f.source }, `export ${f.id}`);
    const u = f.importUrlEnc ? rotate(f.importUrlEnc, { organizationId: f.organizationId, listingId: f.listingId, purpose: "ical-import-url", scope: f.source }, `import ${f.id}`) : null;
    if (t || u) await prisma.channelFeed.update({ where: { id: f.id }, data: { ...(t && { exportTokenEnc: t }), ...(u && { importUrlEnc: u }) } });
  }
  // Owners' bank account numbers (Lot 11).
  for (const o of await prisma.ownerSettings.findMany({ where: { bankAccountEnc: { not: null } }, select: { id: true, organizationId: true, ownerId: true, bankAccountEnc: true } })) {
    const v = rotate(o.bankAccountEnc!, { organizationId: o.organizationId, purpose: "owner-bank-account", scope: o.ownerId }, `bank account ${o.ownerId}`);
    if (v) await prisma.ownerSettings.update({ where: { id: o.id }, data: { bankAccountEnc: v } });
  }
  // Booking e-mails (Lot 7b): the webhook tokens, the raw messages and their details.
  for (const o of await prisma.organization.findMany({ where: { inboundEmailTokenEnc: { not: null } }, select: { id: true, inboundEmailTokenEnc: true } })) {
    const v = rotate(o.inboundEmailTokenEnc!, { organizationId: o.id, purpose: "inbound-email-token" }, `inbound token ${o.id}`);
    if (v) await prisma.organization.update({ where: { id: o.id }, data: { inboundEmailTokenEnc: v } });
  }
  // The external pricing tool's import tokens (V2-4).
  for (const o of await prisma.organization.findMany({ where: { pricingToolTokenEnc: { not: null } }, select: { id: true, pricingToolTokenEnc: true } })) {
    const v = rotate(o.pricingToolTokenEnc!, { organizationId: o.id, purpose: "pricing-tool-token" }, `pricing tool token ${o.id}`);
    if (v) await prisma.organization.update({ where: { id: o.id }, data: { pricingToolTokenEnc: v } });
  }
  for (const m of await prisma.inboundEmail.findMany({ where: { OR: [{ rawEnc: { not: null } }, { detailsEnc: { not: null } }] }, select: { id: true, organizationId: true, messageIdHash: true, rawEnc: true, detailsEnc: true } })) {
    const ctx = { organizationId: m.organizationId, messageIdHash: m.messageIdHash };
    try {
      const raw = m.rawEnc && bytesKeyId(m.rawEnc) !== ring.current.id ? encryptRawEmail(decryptRawEmail(m.rawEnc, ctx, ring), ctx, ring) : null;
      const details = m.detailsEnc && envelopeKeyId(m.detailsEnc) !== ring.current.id ? encryptEmailDetails(decryptEmailDetails<object>(m.detailsEnc, ctx, ring), ctx, ring) : null;
      if (raw || details) {
        await prisma.inboundEmail.update({ where: { id: m.id }, data: { ...(raw && { rawEnc: raw }), ...(details && { detailsEnc: details }) } });
        rotated += 1;
      }
    } catch (e) {
      failed += 1;
      console.error(`inbound e-mail ${m.id}: ${(e as Error).message}`);
    }
  }
  // Messagerie (Lot 8): the guests' identity of each conversation, message texts and translations (attachments: not yet).
  // and its contact key (HMAC with the current key), recomputed from the decrypted identity.
  for (const c of await prisma.conversation.findMany({ where: { guestEnc: { not: null } }, select: { id: true, organizationId: true, guestEnc: true, guestKey: true } })) {
    try {
      const ctx = { organizationId: c.organizationId, conversationId: c.id };
      const reencrypt = envelopeKeyId(c.guestEnc!) !== ring.current.id;
      const guest = decryptGuest(c.guestEnc, ctx, ring);
      const key = identityGuestKey(guest, c.organizationId, ring);
      if (!reencrypt && key === c.guestKey) continue;
      await prisma.conversation.update({ where: { id: c.id }, data: { ...(reencrypt && { guestEnc: encryptGuest(guest, ctx, ring) }), guestKey: key } });
      if (reencrypt) rotated += 1;
      if (key !== c.guestKey) rehashed += 1;
    } catch (e) {
      failed += 1;
      console.error(`conversation ${c.id}: ${(e as Error).message}`);
    }
  }
  for (const m of await prisma.message.findMany({ select: { id: true, organizationId: true, bodyEnc: true, translationEnc: true } })) {
    const ctx = { organizationId: m.organizationId, messageId: m.id };
    try {
      const body = envelopeKeyId(m.bodyEnc) !== ring.current.id ? encryptBody(decryptBody(m.bodyEnc, ctx, ring), ctx, ring) : null;
      const tr = m.translationEnc && envelopeKeyId(m.translationEnc) !== ring.current.id ? encryptTranslation(decryptTranslation(m.translationEnc, ctx, ring), ctx, ring) : null;
      if (body || tr) {
        await prisma.message.update({ where: { id: m.id }, data: { ...(body && { bodyEnc: body }), ...(tr && { translationEnc: tr }) } });
        rotated += 1;
      }
    } catch (e) {
      failed += 1;
      console.error(`message ${m.id}: ${(e as Error).message}`);
    }
  }
  // Identity fiches and scans (Lot 5).
  // Lot 9c: the notes of the list of guests with a problem.
  for (const f of await prisma.guestFlag.findMany({ select: { id: true, organizationId: true, noteEnc: true } })) {
    if (envelopeKeyId(f.noteEnc) === ring.current.id) continue;
    try {
      const ctx = { organizationId: f.organizationId, flagId: f.id };
      await prisma.guestFlag.update({ where: { id: f.id }, data: { noteEnc: encryptFlagNote(decryptFlagNote(f.noteEnc, ctx, ring), ctx, ring) } });
      rotated += 1;
    } catch (e) {
      failed += 1;
      console.error(`guest flag ${f.id}: ${(e as Error).message}`);
    }
  }
  // and its contact keys, recomputed from the stay's contact when it still gives the stored key.
  for (const f of await prisma.guestFlag.findMany({ select: { id: true, organizationId: true, emailKey: true, phoneKey: true, booking: { select: { guestEmail: true, guestPhone: true, guest: { select: { email: true } } } } } })) {
    const k = f.booking ? guestFlagKeyCandidates({ email: f.booking.guestEmail ?? f.booking.guest?.email ?? null, phone: f.booking.guestPhone }, f.organizationId, ring) : { emailKeys: [], phoneKeys: [] };
    const email = f.emailKey && k.emailKeys.includes(f.emailKey) ? k.emailKeys[0] : f.emailKey;
    const phone = f.phoneKey && k.phoneKeys.includes(f.phoneKey) ? k.phoneKeys[0] : f.phoneKey;
    if ((f.emailKey && !k.emailKeys.includes(f.emailKey)) || (f.phoneKey && !k.phoneKeys.includes(f.phoneKey))) unverified += 1;
    if (email === f.emailKey && phone === f.phoneKey) continue;
    await prisma.guestFlag.update({ where: { id: f.id }, data: { emailKey: email, phoneKey: phone } });
    rehashed += 1;
  }
  for (const t of await prisma.traveler.findMany({ select: { id: true, organizationId: true, bookingId: true, identityEnc: true } })) {
    if (!identityNeedsRotation(t.identityEnc, identityRing)) continue;
    const ctx = { organizationId: t.organizationId, bookingId: t.bookingId, travelerId: t.id };
    try {
      await prisma.traveler.update({ where: { id: t.id }, data: { identityEnc: encryptIdentity(decryptIdentity(t.identityEnc, ctx, identityRing), ctx, identityRing) } });
      rotated += 1;
    } catch (e) {
      failed += 1;
      console.error(`traveller ${t.id}: ${(e as Error).message}`);
    }
  }
  // Online check-in signatures (Lot 9a): same key, bound to the stay.
  for (const c of await prisma.onlineCheckin.findMany({ where: { signatureEnc: { not: null } }, select: { bookingId: true, organizationId: true, signatureEnc: true } })) {
    if (!identityNeedsRotation(c.signatureEnc!, identityRing)) continue;
    const ctx = signatureContext(c.organizationId, c.bookingId);
    try {
      await prisma.onlineCheckin.update({ where: { bookingId: c.bookingId }, data: { signatureEnc: encryptIdentity(decryptIdentity(c.signatureEnc!, ctx, identityRing), ctx, identityRing) } });
      rotated += 1;
    } catch (e) {
      failed += 1;
      console.error(`online check-in ${c.bookingId}: ${(e as Error).message}`);
    }
  }
  const storage = fileStorage();
  for (const d of await prisma.travelerDocument.findMany({ select: { id: true, organizationId: true, travelerId: true, storageKey: true, traveler: { select: { bookingId: true } } } })) {
    try {
      const file = await storage.get(d.storageKey);
      if (!file || !documentNeedsRotation(file.bytes, identityRing)) continue;
      const clear = decryptDocument(file.bytes, { organizationId: d.organizationId, travelerId: d.travelerId, storageKey: d.storageKey }, identityRing);
      const key = `identity/${d.organizationId}/${d.traveler.bookingId}/${randomBytes(16).toString("hex")}.enc`;
      await storage.put(key, encryptDocument(clear, { organizationId: d.organizationId, travelerId: d.travelerId, storageKey: key }, identityRing), "application/octet-stream");
      await prisma.travelerDocument.update({ where: { id: d.id }, data: { storageKey: key } });
      await storage.delete(d.storageKey);
      rotated += 1;
    } catch (e) {
      failed += 1;
      console.error(`document ${d.id}: ${(e as Error).message}`);
    }
  }
  console.log(`Keys ${ring.current.id} (guide) and ${identityRing.current.id} (identity): ${rotated} values re-encrypted, ${failed} unreadable.`);
  console.log(`Contact keys: ${rehashed} rows recomputed with the current key, ${unverified} guest-flag entries not checkable (rewritten on their next match).`);
  if (failed) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
