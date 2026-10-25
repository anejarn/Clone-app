import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import type { InboxEmail, InboundMessage } from "@/lib/channels/messaging";
import { todayInTimeZone } from "@/lib/dates";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { MessageChannel } from "@/lib/generated/prisma/enums";
import { audit, appendMessage, bookingConversation, findGuestBooking, normalPhone, senderConversation, senderKeys } from "@/lib/messaging/store";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { encryptAttachment, encryptGuest } from "@/lib/secrets/messaging";
import { fileStorage } from "@/lib/storage";
import { detectLanguage } from "@/lib/translation";
import { db } from "../db";

/**
 * Received messages into the inbox (Lot 8), inside the caller's transaction:
 * - recordInboxEmail(): an e-mail of the organization's receiving address that is a guest's message
 *   (lib/channels/messaging/email-inbox.ts) — called by the booking e-mail processing (lib/server/channels/email/);
 * - ingestWhatsapp(): a WhatsApp provider's webhook delivery (POST /api/messaging/whatsapp).
 * Threading: a platform's message goes to the stay with that platform and reservation code (else to a conversation of
 * that code, linked to the stay once it exists); an e-mail or a WhatsApp message to the sender's stay (current, coming
 * or ended in the last 30 days, by e-mail address or phone), else to the sender's own conversation. Idempotent on the
 * provider's id (the e-mail's Message-ID hash, the WhatsApp message id). Attachments (JPEG, PNG, WebP, PDF, 5 at most)
 * are encrypted before they reach lib/storage (messages/<org>/<message>/…).
 */

type Tx = Prisma.TransactionClient;

const PLATFORM_CHANNEL: Record<string, MessageChannel> = { AIRBNB: "AIRBNB", BOOKING: "BOOKING", AGODA: "AGODA", TRIPCOM: "TRIPCOM" };

export interface InboxResult {
  conversationId: string;
  messageId: string;
  bookingId: string | null;
  listingId: string | null;
  duplicate: boolean;
}

/** A platform's reservation code → its conversation (the stay's when known; one waiting for the stay otherwise). */
async function platformConversation(tx: Tx, organizationId: string, channel: MessageChannel, source: string, code: string | null, guestName: string | null) {
  const booking = code ? await tx.booking.findFirst({ where: { organizationId, source: source as "AIRBNB", externalRef: code }, select: { id: true, listingId: true } }) : null;
  const waiting = code ? await tx.conversation.findFirst({ where: { organizationId, platformRef: code, bookingId: null, channels: { has: channel } }, orderBy: { lastMessageAt: "desc" }, select: { id: true } }) : null;
  if (booking) {
    const own = await tx.conversation.findFirst({ where: { organizationId, bookingId: booking.id }, select: { id: true } });
    if (!own && waiting) {
      await tx.conversation.update({ where: { id: waiting.id }, data: { bookingId: booking.id, listingId: booking.listingId } });
      await audit(tx, { organizationId, actorId: null, action: "conversation.linked", targetType: "conversation", targetId: waiting.id, details: { bookingId: booking.id, by: "platformRef" } });
      return { id: waiting.id, bookingId: booking.id, listingId: booking.listingId };
    }
    const c = await bookingConversation(tx, organizationId, booking.id);
    return { id: c.id, bookingId: booking.id, listingId: booking.listingId };
  }
  if (waiting) return { id: waiting.id, bookingId: null, listingId: null };
  const id = randomUUID();
  await tx.conversation.create({ data: { id, organizationId, platformRef: code, guestEnc: encryptGuest({ name: guestName, phone: null, email: null }, { organizationId, conversationId: id }) } });
  await audit(tx, { organizationId, actorId: null, action: "conversation.created", targetType: "conversation", targetId: id, details: { from: "platform", channel } });
  return { id, bookingId: null, listingId: null };
}

async function storeAttachments(organizationId: string, messageId: string, files: { filename: string; contentType: string; bytes: Uint8Array }[]) {
  const out: { key: string; name: string; contentType: string; size: number }[] = [];
  for (const f of files) {
    const key = `messages/${organizationId}/${messageId}/${randomBytes(12).toString("hex")}.enc`;
    await fileStorage().put(key, encryptAttachment(f.bytes, { organizationId, messageId }), "application/octet-stream");
    out.push({ key, name: f.filename, contentType: f.contentType, size: f.bytes.byteLength });
  }
  return out;
}

export async function recordInboxEmail(tx: Tx, inbox: InboxEmail, o: { organizationId: string; externalId: string; receivedAt: Date; actorId?: string | null }): Promise<InboxResult> {
  const { organizationId } = o;
  const language = detectLanguage(inbox.text);
  let conv: { id: string; bookingId: string | null; listingId: string | null };
  let channel: MessageChannel;
  let attachments: Prisma.InputJsonValue = [];
  const messageId = randomUUID();
  if (inbox.kind === "PLATFORM_MESSAGE") {
    channel = PLATFORM_CHANNEL[inbox.platform] ?? "EMAIL";
    conv = await platformConversation(tx, organizationId, channel, inbox.platform, inbox.code, inbox.guestName);
  } else {
    channel = "EMAIL";
    const bookingId = await findGuestBooking(tx, organizationId, { email: inbox.fromAddress }, todayInTimeZone(MARRAKECH_TIMEZONE, o.receivedAt.getTime()));
    if (bookingId) {
      const b = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { listingId: true } });
      conv = { id: (await bookingConversation(tx, organizationId, bookingId)).id, bookingId, listingId: b.listingId };
    } else {
      const keys = senderKeys("email", inbox.fromAddress, organizationId);
      conv = { id: (await senderConversation(tx, organizationId, keys, { name: inbox.fromName, email: inbox.fromAddress, phone: null })).id, bookingId: null, listingId: null };
    }
  }
  const seen = await tx.message.findUnique({ where: { organizationId_channel_externalId: { organizationId, channel, externalId: o.externalId } }, select: { id: true, conversationId: true } });
  if (seen) return { conversationId: seen.conversationId, messageId: seen.id, bookingId: conv.bookingId, listingId: conv.listingId, duplicate: true };
  if (inbox.kind === "DIRECT" && inbox.attachments.length) attachments = await storeAttachments(organizationId, messageId, inbox.attachments);
  const m = await appendMessage(tx, {
    id: messageId,
    organizationId,
    conversationId: conv.id,
    direction: "IN",
    channel,
    text: inbox.text || "(pièce jointe)",
    subject: inbox.subject,
    language,
    externalId: o.externalId,
    attachments,
    createdAt: o.receivedAt,
  });
  await audit(tx, { organizationId, actorId: o.actorId ?? null, action: "message.received", targetType: "message", targetId: m.id, details: { channel, via: "email", conversationId: conv.id, bookingId: conv.bookingId, attachments: Array.isArray(attachments) ? attachments.length : 0 } });
  return { conversationId: conv.id, messageId: m.id, bookingId: conv.bookingId, listingId: conv.listingId, duplicate: m.duplicate };
}

/** One received WhatsApp (or other provider) message, threaded by the sender's number. */
export async function recordInboundMessage(tx: Tx, organizationId: string, msg: InboundMessage): Promise<InboxResult> {
  const phone = normalPhone(msg.from.phone);
  const bookingId = phone ? await findGuestBooking(tx, organizationId, { phone }, todayInTimeZone(MARRAKECH_TIMEZONE, msg.receivedAt.getTime())) : null;
  let conv: { id: string; bookingId: string | null; listingId: string | null };
  if (bookingId) {
    const b = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { listingId: true } });
    conv = { id: (await bookingConversation(tx, organizationId, bookingId)).id, bookingId, listingId: b.listingId };
  } else {
    const keys = senderKeys("phone", phone, organizationId);
    if (!keys.length) throw new Error("inbound message without a usable phone number");
    conv = { id: (await senderConversation(tx, organizationId, keys, { name: msg.from.name, phone, email: null })).id, bookingId: null, listingId: null };
  }
  const m = await appendMessage(tx, {
    organizationId,
    conversationId: conv.id,
    direction: "IN",
    channel: msg.channel,
    text: msg.text,
    language: detectLanguage(msg.text),
    externalId: msg.externalId.slice(0, 200),
    createdAt: msg.receivedAt,
  });
  if (!m.duplicate) {
    await audit(tx, { organizationId, actorId: null, action: "message.received", targetType: "message", targetId: m.id, details: { channel: msg.channel, via: "webhook", conversationId: conv.id, bookingId: conv.bookingId } });
  }
  return { conversationId: conv.id, messageId: m.id, bookingId: conv.bookingId, listingId: conv.listingId, duplicate: m.duplicate };
}

/** A provider's delivery: every message in its own transaction (one bad message doesn't drop the others). */
export async function ingestInboundMessages(organizationId: string, messages: readonly InboundMessage[]): Promise<{ received: number; duplicates: number; failed: number }> {
  const r = { received: 0, duplicates: 0, failed: 0 };
  for (const msg of messages) {
    try {
      const out = await db.$transaction((tx) => recordInboundMessage(tx, organizationId, msg));
      if (out.duplicate) r.duplicates += 1;
      else r.received += 1;
    } catch (e) {
      // The same message delivered twice at once: the unique key holds; anything else is logged.
      if ((e as { code?: string }).code === "P2002") r.duplicates += 1;
      else {
        r.failed += 1;
        console.error(`[messaging] inbound ${msg.channel} message: ${(e as Error).message}`);
      }
    }
  }
  return r;
}
