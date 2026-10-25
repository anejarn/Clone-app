import { randomUUID } from "node:crypto";
import { whatsappNumber } from "../admin/users";
import type { Prisma } from "../generated/prisma/client";
import type { MessageChannel, MessageDelivery, MessageDirection } from "../generated/prisma/enums";
import { encryptBody, encryptGuest, guestKeyCandidates, identityGuestKey, type GuestIdentity } from "../secrets/messaging";
import type { AuditEntry } from "../server/audit";

/**
 * Writing conversations and messages (Lot 8), inside the caller's transaction — used by the inbox's server code
 * (lib/server/messaging/), the e-mail processing, the worker and the seed. No permission check here (the callers did).
 * Every text is encrypted before it reaches the database (lib/secrets/messaging.ts); audit entries never carry a text,
 * a name or an address.
 */

type Tx = Prisma.TransactionClient;

export const MAX_MESSAGE_TEXT = 8000;

export async function audit(tx: Tx, e: Omit<AuditEntry, "targetType"> & { targetType: AuditEntry["targetType"] }) {
  await tx.auditLog.create({ data: { ...e, details: e.details ?? {} } });
}

/** A guest's normalised phone (digits with the country code) for wa.me and threading. */
export function normalPhone(phone: string | null | undefined): string | null {
  const n = whatsappNumber(phone);
  return n ? `+${n}` : null;
}

/** The guest of a booking: the contact typed or received with it, else the guest's account. */
export async function bookingGuest(tx: Tx, bookingId: string): Promise<GuestIdentity & { locale: string | null }> {
  const b = await tx.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: { guestName: true, guestEmail: true, guestPhone: true, guestLocale: true, guest: { select: { name: true, email: true, phone: true } } },
  });
  return {
    name: b.guestName ?? b.guest?.name ?? null,
    phone: b.guestPhone ?? b.guest?.phone ?? null,
    email: b.guestEmail ?? b.guest?.email ?? null,
    locale: b.guestLocale,
  };
}

/** The conversation of a stay, created (with the guest's contact, encrypted) when it doesn't exist yet. */
export async function bookingConversation(tx: Tx, organizationId: string, bookingId: string, opts: { actorId?: string | null } = {}): Promise<{ id: string; created: boolean }> {
  const found = await tx.conversation.findFirst({ where: { organizationId, bookingId }, select: { id: true } });
  if (found) return { id: found.id, created: false };
  const b = await tx.booking.findFirstOrThrow({ where: { id: bookingId, organizationId }, select: { listingId: true, source: true, externalRef: true } });
  const g = await bookingGuest(tx, bookingId);
  const id = randomUUID();
  await tx.conversation.create({
    data: {
      id,
      organizationId,
      bookingId,
      listingId: b.listingId,
      guestEnc: encryptGuest(g, { organizationId, conversationId: id }),
      guestKey: identityGuestKey(g, organizationId),
      platformRef: b.source !== "DIRECT" && b.source !== "OWNER" ? b.externalRef?.slice(0, 64) ?? null : null,
    },
  });
  await audit(tx, { organizationId, actorId: opts.actorId ?? null, action: "conversation.created", targetType: "conversation", targetId: id, details: { bookingId } });
  return { id, created: true };
}

export interface NewMessage {
  organizationId: string;
  conversationId: string;
  direction: MessageDirection;
  channel: MessageChannel;
  text: string;
  subject?: string | null;
  language?: string | null;
  externalId?: string | null;
  inboundEmailId?: string | null;
  deliveryStatus?: MessageDelivery | null;
  authorId?: string | null;
  attachments?: Prisma.InputJsonValue;
  createdAt?: Date;
  /** Known id (attachments are encrypted with it before the row exists). */
  id?: string;
}

/**
 * Adds a message and keeps the conversation's summary up to date (channels, last message, unread count, status: a
 * received message reopens a closed conversation). Idempotent on (organization, channel, externalId): the same
 * provider message again returns the first one (duplicate: true) and changes nothing.
 */
export async function appendMessage(tx: Tx, m: NewMessage): Promise<{ id: string; duplicate: boolean }> {
  if (m.externalId) {
    const seen = await tx.message.findUnique({ where: { organizationId_channel_externalId: { organizationId: m.organizationId, channel: m.channel, externalId: m.externalId } }, select: { id: true } });
    if (seen) return { id: seen.id, duplicate: true };
  }
  const id = m.id ?? randomUUID();
  const at = m.createdAt ?? new Date();
  await tx.message.create({
    data: {
      id,
      organizationId: m.organizationId,
      conversationId: m.conversationId,
      direction: m.direction,
      channel: m.channel,
      bodyEnc: encryptBody({ text: m.text.slice(0, MAX_MESSAGE_TEXT) || " ", subject: m.subject ?? null }, { organizationId: m.organizationId, messageId: id }),
      language: m.language ?? null,
      externalId: m.externalId ?? null,
      inboundEmailId: m.inboundEmailId ?? null,
      deliveryStatus: m.channel === "NOTE" || m.direction === "IN" ? null : (m.deliveryStatus ?? "MANUAL"),
      authorId: m.authorId ?? null,
      attachments: m.attachments ?? [],
      createdAt: at,
    },
  });
  const conv = await tx.conversation.findUniqueOrThrow({ where: { id: m.conversationId }, select: { channels: true, status: true, lastMessageAt: true } });
  const inbound = m.direction === "IN";
  await tx.conversation.update({
    where: { id: m.conversationId },
    data: {
      ...(m.channel !== "NOTE" && !conv.channels.includes(m.channel) && { channels: { set: [...conv.channels, m.channel] } }),
      ...(at > conv.lastMessageAt && { lastMessageAt: at }),
      ...(inbound && { unreadCount: { increment: 1 } }),
      ...(inbound && conv.status !== "OPEN" && { status: "OPEN", closedAt: null }),
    },
  });
  return { id, duplicate: false };
}

/** The most recent stay of a guest's address (current, coming, or ended in the last 30 days), to thread a message. */
export async function findGuestBooking(tx: Tx, organizationId: string, by: { email?: string | null; phone?: string | null }, today: Date): Promise<string | null> {
  if (!by.email && !by.phone) return null;
  const since = new Date(today.getTime() - 30 * 86_400_000);
  const rows = await tx.booking.findMany({
    where: {
      organizationId,
      status: "CONFIRMED",
      source: { not: "OWNER" },
      checkOut: { gte: since },
      OR: [
        ...(by.email ? [{ guestEmail: { equals: by.email, mode: "insensitive" as const } }, { guest: { email: { equals: by.email, mode: "insensitive" as const } } }] : []),
        ...(by.phone ? [{ guestPhone: { not: null } }, { guest: { phone: { not: null } } }] : []),
      ],
    },
    select: { id: true, guestPhone: true, guestEmail: true, checkIn: true, checkOut: true, guest: { select: { email: true, phone: true } } },
    orderBy: { checkIn: "asc" },
    take: 500,
  });
  const wanted = by.phone ? whatsappNumber(by.phone) : null;
  const email = by.email?.toLowerCase() ?? null;
  const matches = rows.filter(
    (r) =>
      (email && (r.guestEmail?.toLowerCase() === email || r.guest?.email.toLowerCase() === email)) ||
      (wanted && (whatsappNumber(r.guestPhone) === wanted || whatsappNumber(r.guest?.phone) === wanted)),
  );
  // The stay closest to today: in progress or next, else the last one.
  const next = matches.find((r) => r.checkOut.getTime() >= today.getTime());
  return (next ?? matches.at(-1))?.id ?? null;
}

/**
 * The conversation of a sender without a known stay (an e-mail address, a WhatsApp number): the latest one with one of
 * the sender's keys (guestKeyCandidates: the current one first, then older ones — rewritten with the current key when
 * found under one of them), else a new one (identity encrypted).
 */
export async function senderConversation(tx: Tx, organizationId: string, keys: readonly string[], guest: GuestIdentity, opts: { platformRef?: string | null; listingId?: string | null } = {}): Promise<{ id: string; created: boolean }> {
  const key = keys[0];
  if (!key) throw new Error("senderConversation: no key");
  const found = await tx.conversation.findFirst({ where: { organizationId, guestKey: { in: [...keys] }, bookingId: null }, orderBy: { lastMessageAt: "desc" }, select: { id: true, guestKey: true } });
  if (found) {
    if (found.guestKey !== key) await tx.conversation.update({ where: { id: found.id }, data: { guestKey: key } });
    return { id: found.id, created: false };
  }
  const id = randomUUID();
  await tx.conversation.create({
    data: { id, organizationId, guestKey: key, guestEnc: encryptGuest(guest, { organizationId, conversationId: id }), platformRef: opts.platformRef ?? null, listingId: opts.listingId ?? null },
  });
  await audit(tx, { organizationId, actorId: null, action: "conversation.created", targetType: "conversation", targetId: id, details: { from: key.split(":")[0] } });
  return { id, created: true };
}

/** The keys a sender's conversation may carry, the current one first ([] without a usable address). */
export function senderKeys(kind: "email" | "phone", value: string | null | undefined, organizationId: string): string[] {
  return guestKeyCandidates(kind, value, organizationId);
}
