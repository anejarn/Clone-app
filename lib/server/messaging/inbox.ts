import "server-only";
import { adapterFor, channelCapabilities, mailtoLink, whatsappLink, type ChannelCapabilities, type ManualRoute } from "@/lib/channels/messaging";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { BookingSource, ConversationStatus, MessageChannel, MessageDelivery } from "@/lib/generated/prisma/enums";
import { stayValues } from "@/lib/messaging/auto";
import { audit, appendMessage, bookingConversation } from "@/lib/messaging/store";
import { readTexts, renderTemplate } from "@/lib/messaging/template";
import { decryptBody, decryptGuest, decryptTranslation, encryptTranslation, ignoreDecryptError, type GuestIdentity } from "./crypto";
import { messageTranslator, isTranslationLanguage } from "@/lib/translation";
import { aiProvider } from "@/lib/ai";
import { aiTranslateMessage } from "../ai/messages";
import { aiAvailability } from "../ai/settings";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";

/**
 * The inbox (Lot 8): conversations and messages of the caller's organization. Associés only in V1 (the actions and
 * pages check the role: requireAdminAction / requireAdminPage("/admin/messagerie")); every query takes the caller's
 * organization, so another organization's conversation or message is « introuvable » like an unknown one. Texts are
 * decrypted in memory for the page only; audit entries carry ids, channels and outcomes, never a text or a contact.
 *
 * Sending: no provider is chosen. « Envoyer » writes the message and hands it to the channel's adapter
 * (lib/channels/messaging): a provider that delivers marks it SENT; otherwise it waits « À envoyer » (MANUAL) with the
 * team's own route — « Ouvrir WhatsApp » (wa.me), « Ouvrir l'e-mail » (mailto:) or « Copier » for the platforms'
 * messaging (no official API before V3-8) — and « Marquer envoyé » once done.
 */

const notFound = () => new AppError(404, "NOT_FOUND", "Conversation introuvable.");
const messageNotFound = () => new AppError(404, "NOT_FOUND", "Message introuvable.");

export interface ConversationFilters {
  unread?: boolean;
  channel?: MessageChannel;
  listingId?: string;
  bookingId?: string;
  /** A member's id, or "none" for nobody. */
  assignee?: string;
  status?: ConversationStatus | "ALL" | "ACTIVE";
}

const LIST_LIMIT = 100;

function safeGuest(env: string | null, organizationId: string, conversationId: string): GuestIdentity {
  try {
    return decryptGuest(env, { organizationId, conversationId });
  } catch (e) {
    ignoreDecryptError(e);
    return { name: null, phone: null, email: null };
  }
}

function safeBody(env: string, organizationId: string, messageId: string): { text: string; subject: string | null } {
  try {
    const b = decryptBody(env, { organizationId, messageId });
    return { text: b.text, subject: b.subject ?? null };
  } catch (e) {
    ignoreDecryptError(e);
    return { text: "(message illisible : clé de chiffrement inconnue)", subject: null };
  }
}

const bookingSelect = { id: true, checkIn: true, checkOut: true, source: true, externalRef: true, status: true, guestLocale: true, listing: { select: { id: true, title: true } } } satisfies Prisma.BookingSelect;

export async function listConversations(actor: Authorized, f: ConversationFilters = {}) {
  const { organizationId } = actor;
  const where: Prisma.ConversationWhereInput = {
    organizationId,
    ...(f.unread && { unreadCount: { gt: 0 } }),
    ...(f.channel && { channels: { has: f.channel } }),
    ...(f.listingId && { listingId: f.listingId }),
    ...(f.bookingId && { bookingId: f.bookingId }),
    ...(f.assignee === "none" ? { assigneeId: null } : f.assignee ? { assigneeId: f.assignee } : {}),
    ...(f.status === "ALL" ? {} : f.status && f.status !== "ACTIVE" ? { status: f.status } : { status: { in: ["OPEN", "PENDING"] } }),
  };
  const rows = await db.conversation.findMany({
    where,
    orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
    take: LIST_LIMIT + 1,
    select: {
      id: true,
      guestEnc: true,
      channels: true,
      status: true,
      unreadCount: true,
      lastMessageAt: true,
      platformRef: true,
      assignee: { select: { id: true, name: true } },
      listing: { select: { id: true, title: true } },
      booking: { select: bookingSelect },
      messages: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { id: true, bodyEnc: true, direction: true, channel: true } },
    },
  });
  const items = rows.slice(0, LIST_LIMIT).map((c) => {
    const last = c.messages[0];
    const g = safeGuest(c.guestEnc, organizationId, c.id);
    return {
      id: c.id,
      guestName: g.name,
      channels: c.channels,
      status: c.status,
      unreadCount: c.unreadCount,
      lastMessageAt: c.lastMessageAt.toISOString(),
      platformRef: c.platformRef,
      assignee: c.assignee,
      listing: c.listing ?? c.booking?.listing ?? null,
      booking: c.booking ? { id: c.booking.id, checkIn: c.booking.checkIn.toISOString().slice(0, 10), checkOut: c.booking.checkOut.toISOString().slice(0, 10), source: c.booking.source, externalRef: c.booking.externalRef } : null,
      preview: last ? { text: safeBody(last.bodyEnc, organizationId, last.id).text.replace(/\s+/g, " ").slice(0, 140), direction: last.direction, channel: last.channel } : null,
    };
  });
  return { items, truncated: rows.length > LIST_LIMIT };
}

export async function unreadCount(organizationId: string): Promise<number> {
  const r = await db.conversation.aggregate({ where: { organizationId, unreadCount: { gt: 0 } }, _count: true });
  return r._count;
}

/** The manual routes of a message waiting to be sent: wa.me, mailto:, the text to copy. */
export function manualLinks(channel: MessageChannel, guest: GuestIdentity, text: string, subject: string | null): { route: ManualRoute | null; whatsapp: string | null; mailto: string | null } {
  if (channel === "NOTE") return { route: null, whatsapp: null, mailto: null };
  if (channel === "WHATSAPP") return { route: "whatsapp", whatsapp: whatsappLink(guest.phone, text), mailto: null };
  if (channel === "EMAIL") return { route: "email", whatsapp: null, mailto: mailtoLink(guest.email, subject ?? "", text) };
  return { route: "copy", whatsapp: null, mailto: null };
}

/** The channel a reply goes by first: the last one the guest wrote on, else the stay's platform, else WhatsApp/e-mail. */
export function defaultReplyChannel(lastInbound: MessageChannel | null, source: BookingSource | null, guest: GuestIdentity): MessageChannel {
  if (lastInbound && lastInbound !== "NOTE") return lastInbound;
  if (source && (["AIRBNB", "BOOKING", "AGODA", "TRIPCOM"] as string[]).includes(source)) return source as MessageChannel;
  if (guest.phone) return "WHATSAPP";
  if (guest.email) return "EMAIL";
  return "WHATSAPP";
}

export async function getConversation(actor: Authorized, id: string) {
  const { organizationId } = actor;
  const c = await db.conversation.findFirst({
    where: { id, organizationId },
    select: {
      id: true,
      guestEnc: true,
      channels: true,
      status: true,
      unreadCount: true,
      platformRef: true,
      createdAt: true,
      assignee: { select: { id: true, name: true } },
      listing: { select: { id: true, title: true } },
      booking: { select: bookingSelect },
      messages: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: 500,
        select: {
          id: true,
          direction: true,
          channel: true,
          bodyEnc: true,
          language: true,
          translationEnc: true,
          translationLanguage: true,
          attachments: true,
          deliveryStatus: true,
          sentVia: true,
          sentAt: true,
          sentById: true,
          authorId: true,
          createdAt: true,
          autoMessage: { select: { trigger: true, missing: true } },
        },
      },
    },
  });
  if (!c) return null;
  const guest = safeGuest(c.guestEnc, organizationId, c.id);
  const people = [...new Set(c.messages.flatMap((m) => [m.authorId, m.sentById]).filter((x): x is string => !!x))];
  const names = new Map((people.length ? await db.user.findMany({ where: { id: { in: people }, organizationId }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  const messages = c.messages.map((m) => {
    const body = safeBody(m.bodyEnc, organizationId, m.id);
    let translation: string | null = null;
    if (m.translationEnc) {
      try {
        translation = decryptTranslation(m.translationEnc, { organizationId, messageId: m.id });
      } catch (e) {
        ignoreDecryptError(e);
      }
    }
    const attachments = (Array.isArray(m.attachments) ? m.attachments : []) as { key: string; name: string; contentType: string; size: number }[];
    return {
      id: m.id,
      direction: m.direction,
      channel: m.channel,
      text: body.text,
      subject: body.subject,
      language: m.language,
      translation,
      translationLanguage: m.translationLanguage,
      attachments: attachments.map((a, index) => ({ index, name: a.name, contentType: a.contentType, size: a.size })),
      deliveryStatus: m.deliveryStatus,
      sentVia: m.sentVia,
      sentAt: m.sentAt?.toISOString() ?? null,
      author: m.authorId ? (names.get(m.authorId) ?? "Équipe") : m.direction === "OUT" ? "Sigma (automatique)" : null,
      sentBy: m.sentById ? (names.get(m.sentById) ?? null) : null,
      createdAt: m.createdAt.toISOString(),
      auto: m.autoMessage ? { trigger: m.autoMessage.trigger, missing: m.autoMessage.missing } : null,
      links: m.deliveryStatus === "MANUAL" ? manualLinks(m.channel, guest, body.text, body.subject) : null,
    };
  });
  const lastInbound = [...c.messages].reverse().find((m) => m.direction === "IN")?.channel ?? null;
  return {
    id: c.id,
    guest,
    channels: c.channels,
    status: c.status,
    unreadCount: c.unreadCount,
    platformRef: c.platformRef,
    assignee: c.assignee,
    listing: c.listing ?? c.booking?.listing ?? null,
    booking: c.booking
      ? { id: c.booking.id, checkIn: c.booking.checkIn.toISOString().slice(0, 10), checkOut: c.booking.checkOut.toISOString().slice(0, 10), source: c.booking.source, externalRef: c.booking.externalRef, status: c.booking.status, guestLocale: c.booking.guestLocale }
      : null,
    messages,
    replyChannel: defaultReplyChannel(lastInbound, c.booking?.source ?? null, guest),
    capabilities: channelCapabilities(),
  };
}

export type ConversationDetail = NonNullable<Awaited<ReturnType<typeof getConversation>>>;

/** The templates, rendered for this conversation's stay in the guest's language (the composer's « Modèles »). */
export async function composerTemplates(actor: Authorized, conversationId: string) {
  const c = await db.conversation.findFirst({ where: { id: conversationId, organizationId: actor.organizationId }, select: { bookingId: true, booking: { select: { guestLocale: true } } } });
  if (!c) return [];
  const templates = await db.messageTemplate.findMany({ where: { organizationId: actor.organizationId }, orderBy: [{ trigger: { sort: "asc", nulls: "last" } }, { position: "asc" }, { name: "asc" }] });
  // Without a stay, the placeholders stay empty (they are reported in the text).
  const ctx = c.bookingId ? await db.$transaction((tx) => stayValues(tx, c.bookingId!, { withGuideLink: false })) : null;
  return templates.map((t) => {
    const r = renderTemplate({ bodies: readTexts(t.bodies), subjects: readTexts(t.subjects) }, ctx?.locale ?? c.booking?.guestLocale ?? null, ctx?.values ?? {});
    return { id: t.id, name: t.name, trigger: t.trigger, text: r.text, subject: r.subject, locale: r.locale, missing: r.missing };
  });
}

async function findConversation(tx: Prisma.TransactionClient, actor: Authorized, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "conversations" WHERE "id" = ${id} AND "organizationId" = ${actor.organizationId} FOR UPDATE`;
  if (!rows[0]) throw notFound();
  return rows[0].id;
}

export interface SendOutcome {
  messageId: string;
  status: MessageDelivery;
  capabilities: ChannelCapabilities;
}

/** Hands a QUEUED message to its adapter, after the write committed (a provider is never called inside a transaction). */
export async function deliver(organizationId: string, messageId: string, kind: string): Promise<MessageDelivery> {
  const m = await db.message.findFirst({ where: { id: messageId, organizationId }, select: { id: true, channel: true, bodyEnc: true, deliveryStatus: true, conversation: { select: { id: true, guestEnc: true } } } });
  if (!m || m.deliveryStatus !== "QUEUED") return m?.deliveryStatus ?? "MANUAL";
  const guest = safeGuest(m.conversation.guestEnc, organizationId, m.conversation.id);
  const body = safeBody(m.bodyEnc, organizationId, m.id);
  const r = await adapterFor(m.channel).send({ organizationId, kind, to: guest, subject: body.subject ?? "", text: body.text });
  const data: Prisma.MessageUpdateManyMutationInput =
    r.status === "SENT" ? { deliveryStatus: "SENT", sentAt: new Date(), sentVia: r.provider.slice(0, 60), ...(r.externalId && { externalId: r.externalId.slice(0, 200) }) } : r.status === "FAILED" ? { deliveryStatus: "FAILED", sentVia: r.provider.slice(0, 60) } : { deliveryStatus: "MANUAL" };
  await db.$transaction(async (tx) => {
    const u = await tx.message.updateMany({ where: { id: m.id, deliveryStatus: "QUEUED" }, data });
    if (u.count && r.status !== "MANUAL") {
      await audit(tx, { organizationId, actorId: null, action: "message.sent", targetType: "message", targetId: m.id, details: { channel: m.channel, via: r.provider, delivered: r.status === "SENT", ...(r.status === "FAILED" && { error: r.error.slice(0, 200) }) } });
    }
  });
  return data.deliveryStatus as MessageDelivery;
}

/** « Envoyer »: the team's reply on a channel. */
export async function sendReply(actor: Authorized, conversationId: string, input: { channel: MessageChannel; text: string; subject: string }): Promise<SendOutcome> {
  const caps = adapterFor(input.channel).capabilities();
  const messageId = await db.$transaction(async (tx) => {
    await findConversation(tx, actor, conversationId);
    const m = await appendMessage(tx, {
      organizationId: actor.organizationId,
      conversationId,
      direction: "OUT",
      channel: input.channel,
      text: input.text,
      subject: input.subject || null,
      deliveryStatus: caps.canSend ? "QUEUED" : "MANUAL",
      authorId: actor.user.id,
    });
    // Answering clears the unread count.
    await tx.conversation.update({ where: { id: conversationId }, data: { unreadCount: 0 } });
    await audit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "message.created", targetType: "message", targetId: m.id, details: { conversationId, channel: input.channel, delivery: caps.canSend ? "QUEUED" : "MANUAL", provider: caps.provider } });
    return m.id;
  });
  const status = caps.canSend ? await deliver(actor.organizationId, messageId, "reply") : "MANUAL";
  return { messageId, status, capabilities: caps };
}

export async function addNote(actor: Authorized, conversationId: string, text: string): Promise<{ messageId: string }> {
  return db.$transaction(async (tx) => {
    await findConversation(tx, actor, conversationId);
    const m = await appendMessage(tx, { organizationId: actor.organizationId, conversationId, direction: "OUT", channel: "NOTE", text, authorId: actor.user.id });
    await audit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "message.note_added", targetType: "message", targetId: m.id, details: { conversationId } });
    return { messageId: m.id };
  });
}

export const MANUAL_ROUTES: readonly ManualRoute[] = ["whatsapp", "email", "copy"];

/** « Marquer envoyé »: a message waiting « À envoyer » was sent by hand (wa.me, mailto:, copied into a platform). */
export async function markSent(actor: Authorized, messageId: string, route: ManualRoute): Promise<void> {
  await db.$transaction(async (tx) => {
    const m = await tx.message.findFirst({ where: { id: messageId, organizationId: actor.organizationId }, select: { id: true, deliveryStatus: true, channel: true, conversationId: true } });
    if (!m) throw messageNotFound();
    if (m.deliveryStatus === "SENT" || m.deliveryStatus === "DELIVERED") return;
    if (m.deliveryStatus !== "MANUAL" && m.deliveryStatus !== "FAILED") throw new AppError(409, "NOT_MANUAL", "Ce message n'est pas à envoyer à la main.");
    await tx.message.update({ where: { id: m.id }, data: { deliveryStatus: "SENT", sentAt: new Date(), sentVia: `manual:${route}`, sentById: actor.user.id } });
    await audit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "message.sent", targetType: "message", targetId: m.id, details: { conversationId: m.conversationId, channel: m.channel, via: `manual:${route}`, delivered: false } });
  });
}

export async function setConversationStatus(actor: Authorized, id: string, status: ConversationStatus): Promise<void> {
  await db.$transaction(async (tx) => {
    await findConversation(tx, actor, id);
    const c = await tx.conversation.findUniqueOrThrow({ where: { id }, select: { status: true } });
    if (c.status === status) return;
    await tx.conversation.update({ where: { id }, data: { status, closedAt: status === "CLOSED" ? new Date() : null, ...(status === "CLOSED" && { unreadCount: 0 }) } });
    await audit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "conversation.status_changed", targetType: "conversation", targetId: id, details: { from: c.status, to: status } });
  });
}

export async function assignConversation(actor: Authorized, id: string, assigneeId: string | null): Promise<void> {
  await db.$transaction(async (tx) => {
    await findConversation(tx, actor, id);
    if (assigneeId) {
      const ok = await tx.user.findFirst({ where: { id: assigneeId, organizationId: actor.organizationId, role: "ADMIN", deactivatedAt: null }, select: { id: true } });
      if (!ok) throw new AppError(422, "INVALID_ASSIGNEE", "Choisissez un associé actif de l'organisation.");
    }
    const c = await tx.conversation.findUniqueOrThrow({ where: { id }, select: { assigneeId: true } });
    if (c.assigneeId === assigneeId) return;
    await tx.conversation.update({ where: { id }, data: { assigneeId } });
    await audit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "conversation.assigned", targetType: "conversation", targetId: id, details: { from: c.assigneeId, to: assigneeId } });
  });
}

/** Opened by an associé: nothing unread any more (not audited: reading isn't a change). */
export async function markRead(actor: Authorized, id: string): Promise<void> {
  const r = await db.conversation.updateMany({ where: { id, organizationId: actor.organizationId, unreadCount: { gt: 0 } }, data: { unreadCount: 0 } });
  if (!r.count && !(await db.conversation.findFirst({ where: { id, organizationId: actor.organizationId }, select: { id: true } }))) throw notFound();
}

/** A translation typed by the team (no provider), or cleared with an empty text. */
export async function setTranslation(actor: Authorized, messageId: string, language: string, text: string): Promise<void> {
  if (text && !isTranslationLanguage(language)) throw new AppError(422, "INVALID_LANGUAGE", "Langue inconnue.");
  await db.$transaction(async (tx) => {
    const m = await tx.message.findFirst({ where: { id: messageId, organizationId: actor.organizationId }, select: { id: true, conversationId: true } });
    if (!m) throw messageNotFound();
    await tx.message.update({
      where: { id: m.id },
      data: text ? { translationEnc: encryptTranslation(text, { organizationId: actor.organizationId, messageId: m.id }), translationLanguage: language } : { translationEnc: null, translationLanguage: null },
    });
    await audit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "message.translation_set", targetType: "message", targetId: m.id, details: { conversationId: m.conversationId, language: text ? language : null, by: "hand" } });
  });
}

/** « Traduire »: asks the translation provider; null when there is none (the team types the translation). */
export async function translateMessage(actor: Authorized, messageId: string, to: string): Promise<string | null> {
  if (!isTranslationLanguage(to)) throw new AppError(422, "INVALID_LANGUAGE", "Langue inconnue.");
  const m = await db.message.findFirst({ where: { id: messageId, organizationId: actor.organizationId }, select: { id: true, bodyEnc: true, language: true, conversationId: true } });
  if (!m) throw messageNotFound();
  // Lot 13: the AI, when the organization turned it on (redacted text, quota, journal: lib/server/ai/messages.ts);
  // otherwise the plugged-in translator, if any.
  const ai = (await aiAvailability(actor.organizationId, "messageTranslation")).ok;
  const t = messageTranslator();
  const by = ai ? `ai:${aiProvider().name}` : t.name;
  const out = ai ? await aiTranslateMessage(actor, m.id, to) : await t.translate(safeBody(m.bodyEnc, actor.organizationId, m.id).text, to, m.language);
  if (!out) return null;
  await db.$transaction(async (tx) => {
    await tx.message.update({ where: { id: m.id }, data: { translationEnc: encryptTranslation(out, { organizationId: actor.organizationId, messageId: m.id }), translationLanguage: to } });
    await audit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "message.translation_set", targetType: "message", targetId: m.id, details: { conversationId: m.conversationId, language: to, by } });
  });
  return out;
}

/** The conversation of a stay (from the booking's page), created when it doesn't exist. */
export async function openBookingConversation(actor: Authorized, bookingId: string): Promise<string> {
  return db.$transaction(async (tx) => {
    const b = await tx.booking.findFirst({ where: { id: bookingId, organizationId: actor.organizationId }, select: { id: true, source: true } });
    if (!b || b.source === "OWNER") throw new AppError(404, "NOT_FOUND", "Réservation introuvable.");
    return (await bookingConversation(tx, actor.organizationId, b.id, { actorId: actor.user.id })).id;
  });
}

/** An attachment of a received message, decrypted (associés of the organization only). */
export async function readAttachment(actor: Authorized, messageId: string, index: number): Promise<{ bytes: Uint8Array; contentType: string; name: string } | null> {
  const m = await db.message.findFirst({ where: { id: messageId, organizationId: actor.organizationId }, select: { id: true, attachments: true } });
  const list = (Array.isArray(m?.attachments) ? m!.attachments : []) as { key: string; name: string; contentType: string }[];
  const a = list[index];
  if (!m || !a || typeof a.key !== "string" || !a.key.startsWith(`messages/${actor.organizationId}/${m.id}/`)) return null;
  const { fileStorage } = await import("@/lib/storage");
  const { decryptAttachment } = await import("@/lib/secrets/messaging");
  const f = await fileStorage().get(a.key);
  if (!f) return null;
  try {
    return { bytes: decryptAttachment(f.bytes, { organizationId: actor.organizationId, messageId: m.id }), contentType: a.contentType, name: a.name };
  } catch {
    return null;
  }
}

