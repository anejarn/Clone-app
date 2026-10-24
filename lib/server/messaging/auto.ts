import "server-only";
import { adapterFor } from "@/lib/channels/messaging";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { MessageChannel } from "@/lib/generated/prisma/enums";
import { materializeAutoMessage } from "@/lib/messaging/auto";
import { syncBookingAutoMessages } from "@/lib/messaging/plan";
import { audit } from "@/lib/messaging/store";
import { decryptBody, decryptGuest, ignoreDecryptError } from "./crypto";
import { deliver, manualLinks } from "./inbox";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";

/**
 * Automatic messages of the stays (Lot 8): the worker's run (every 10 minutes, lib/server/jobs/worker.ts) and the
 * « À envoyer » list of the inbox.
 *
 * runAutoMessages(): (1) plans the stays not over yet again (a template turned on or re-timed since, a home's setting:
 * lib/messaging/plan.ts, idempotent), (2) makes the message of every due one (lib/messaging/auto.ts: rendered in the
 * guest's language, threaded to the stay's conversation; once per stay and trigger, even with two workers), (3) hands
 * each to its channel's adapter: without a provider it waits « À envoyer » (MANUAL), and the team sends it with one
 * click (wa.me, mailto:, copy) then « Marquer envoyé ».
 */

const canSend = (c: MessageChannel) => adapterFor(c).capabilities().canSend;

/** Re-plans every guest stay not over yet (2 days of margin), in small transactions. */
export async function ensurePlans(now = new Date()): Promise<{ bookings: number }> {
  const since = new Date(now.getTime() - 2 * 86_400_000);
  const ids = await db.booking.findMany({
    where: { status: "CONFIRMED", source: { not: "OWNER" }, channelBlock: false, checkOut: { gte: since }, listing: { category: "HOME" } },
    select: { id: true },
    orderBy: { checkIn: "asc" },
    take: 5000,
  });
  for (const { id } of ids) await db.$transaction((tx) => syncBookingAutoMessages(tx, id, { now }));
  return { bookings: ids.length };
}

export async function runAutoMessages(opts: { now?: Date; limit?: number } = {}): Promise<{ planned: number; created: number; skipped: number; sent: number; manual: number }> {
  const now = opts.now ?? new Date();
  const { bookings } = await ensurePlans(now);
  const due = await db.autoMessage.findMany({ where: { status: "SCHEDULED", scheduledAt: { lte: now } }, select: { id: true, trigger: true, organizationId: true }, orderBy: { scheduledAt: "asc" }, take: opts.limit ?? 200 });
  const out = { planned: bookings, created: 0, skipped: 0, sent: 0, manual: 0 };
  for (const d of due) {
    try {
      const r = await db.$transaction((tx) => materializeAutoMessage(tx, d.id, { now, canSend }), { timeout: 30_000 });
      if (r.kind === "SKIPPED") out.skipped += 1;
      if (r.kind !== "CREATED") continue;
      out.created += 1;
      const status = r.queued ? await deliver(d.organizationId, r.messageId, `auto:${d.trigger}`) : "MANUAL";
      if (status === "SENT") out.sent += 1;
      else out.manual += 1;
    } catch (e) {
      console.error(`[worker] automatic message ${d.id}: ${(e as Error).message}`);
    }
  }
  return out;
}

const autoNotFound = () => new AppError(404, "NOT_FOUND", "Message automatique introuvable.");

/** « Préparer maintenant »: makes a planned automatic message now (ahead of its time), to send it by hand. */
export async function prepareAutoMessage(actor: Authorized, id: string, now = new Date()): Promise<{ messageId: string | null; skipped: string | null }> {
  const row = await db.autoMessage.findFirst({ where: { id, organizationId: actor.organizationId }, select: { id: true, status: true, trigger: true } });
  if (!row) throw autoNotFound();
  if (row.status !== "SCHEDULED") throw new AppError(409, "NOT_SCHEDULED", "Ce message n'est plus planifié.");
  const r = await db.$transaction((tx) => materializeAutoMessage(tx, row.id, { now, canSend, actorId: actor.user.id, force: true }), { timeout: 30_000 });
  if (r.kind === "GONE") throw new AppError(409, "NOT_SCHEDULED", "Ce message n'est plus planifié.");
  if (r.kind === "SKIPPED") return { messageId: null, skipped: r.reason };
  if (r.queued) await deliver(actor.organizationId, r.messageId, `auto:${row.trigger}`);
  return { messageId: r.messageId, skipped: null };
}

/** « Ne pas envoyer »: a planned automatic message (or one waiting to be sent by hand) is dropped for this stay. */
export async function skipAutoMessage(actor: Authorized, id: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "automatic_messages" WHERE "id" = ${id} AND "organizationId" = ${actor.organizationId} FOR UPDATE`;
    if (!rows[0]) throw autoNotFound();
    const row = await tx.autoMessage.findUniqueOrThrow({ where: { id }, select: { id: true, status: true, trigger: true, bookingId: true, messageId: true } });
    if (row.status === "CREATED" && row.messageId) {
      const m = await tx.message.findUnique({ where: { id: row.messageId }, select: { deliveryStatus: true } });
      if (m && m.deliveryStatus !== "MANUAL") throw new AppError(409, "ALREADY_SENT", "Ce message est déjà parti.");
      if (m) await tx.message.delete({ where: { id: row.messageId } });
    } else if (row.status !== "SCHEDULED") throw new AppError(409, "NOT_SCHEDULED", "Ce message n'est plus à envoyer.");
    await tx.autoMessage.update({ where: { id }, data: { status: "SKIPPED", skippedReason: "BY_HAND", messageId: null } });
    await audit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "auto_message.skipped", targetType: "auto_message", targetId: id, details: { bookingId: row.bookingId, trigger: row.trigger } });
  });
}

const safe = <T,>(fn: () => T, fallback: T): T => {
  try {
    return fn();
  } catch (e) {
    ignoreDecryptError(e);
    return fallback;
  }
};

/**
 * « À envoyer »: every message waiting to be sent by hand (automatic ones and the team's replies), oldest first, with
 * its one-click routes; and the automatic messages planned in the next `hours`, with « Préparer maintenant ».
 */
export async function toSendList(actor: Authorized, opts: { now?: Date; hours?: number } = {}) {
  const now = opts.now ?? new Date();
  const { organizationId } = actor;
  const waiting = await db.message.findMany({
    where: { organizationId, deliveryStatus: { in: ["MANUAL", "FAILED"] } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 200,
    select: {
      id: true,
      channel: true,
      bodyEnc: true,
      deliveryStatus: true,
      createdAt: true,
      autoMessage: { select: { trigger: true, missing: true } },
      conversation: { select: { id: true, guestEnc: true, listing: { select: { title: true } }, booking: { select: { id: true, checkIn: true, checkOut: true, source: true, externalRef: true, listing: { select: { title: true } } } } } },
    },
  });
  const planned: Prisma.AutoMessageWhereInput = { organizationId, status: "SCHEDULED", scheduledAt: { lte: new Date(now.getTime() + (opts.hours ?? 72) * 3_600_000) } };
  const upcoming = await db.autoMessage.findMany({
    where: planned,
    orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
    take: 200,
    select: { id: true, trigger: true, scheduledAt: true, booking: { select: { id: true, guestName: true, checkIn: true, checkOut: true, source: true, listing: { select: { title: true } }, guest: { select: { name: true } } } } },
  });
  return {
    waiting: waiting.map((m) => {
      const guest = safe(() => decryptGuest(m.conversation.guestEnc, { organizationId, conversationId: m.conversation.id }), { name: null, phone: null, email: null });
      const body = safe(() => decryptBody(m.bodyEnc, { organizationId, messageId: m.id }), { text: "(message illisible)", subject: null });
      const b = m.conversation.booking;
      return {
        id: m.id,
        conversationId: m.conversation.id,
        channel: m.channel,
        deliveryStatus: m.deliveryStatus,
        createdAt: m.createdAt.toISOString(),
        guestName: guest.name,
        listingTitle: b?.listing.title ?? m.conversation.listing?.title ?? null,
        booking: b ? { id: b.id, checkIn: b.checkIn.toISOString().slice(0, 10), checkOut: b.checkOut.toISOString().slice(0, 10), source: b.source, externalRef: b.externalRef } : null,
        auto: m.autoMessage,
        text: body.text,
        subject: body.subject ?? null,
        links: manualLinks(m.channel, guest, body.text, body.subject ?? null),
      };
    }),
    upcoming: upcoming.map((a) => ({
      id: a.id,
      trigger: a.trigger,
      scheduledAt: a.scheduledAt.toISOString(),
      due: a.scheduledAt <= now,
      bookingId: a.booking.id,
      guestName: a.booking.guestName ?? a.booking.guest?.name ?? null,
      listingTitle: a.booking.listing.title,
      checkIn: a.booking.checkIn.toISOString().slice(0, 10),
      checkOut: a.booking.checkOut.toISOString().slice(0, 10),
      source: a.booking.source,
    })),
  };
}

export async function toSendCount(organizationId: string): Promise<number> {
  return db.message.count({ where: { organizationId, deliveryStatus: { in: ["MANUAL", "FAILED"] } } });
}

/** A stay's automatic messages (the booking's page). */
export async function bookingAutoMessages(organizationId: string, bookingId: string) {
  return db.autoMessage.findMany({ where: { organizationId, bookingId }, orderBy: { scheduledAt: "asc" }, select: { id: true, trigger: true, status: true, scheduledAt: true, skippedReason: true, messageId: true, missing: true } });
}
