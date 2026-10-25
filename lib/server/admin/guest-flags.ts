import "server-only";
import { randomUUID } from "node:crypto";
import type { GuestFlagCategory } from "@/lib/generated/prisma/enums";
import type { GuestFlagInput } from "@/lib/guest-flags/form";
import { retentionCutoff } from "@/lib/guest-flags/form";
import { todayInTimeZone } from "@/lib/dates";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { decryptFlagNote, encryptFlagNote, guestFlagKeyCandidates, guestFlagKeys } from "@/lib/secrets/guest-flags";
import { SecretDecryptError } from "@/lib/secrets/access-codes";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";

/**
 * The internal list of guests with a problem (Lot 9c, « Voyageurs signalés », loi 09-08). Associés only (the caller
 * checked GUEST_FLAGS_PATH's roles; every function takes them and their organization). An entry is made from a stay:
 * category, incident date, short factual note (encrypted, lib/secrets/guest-flags.ts) and the stay's guest e-mail and
 * phone as keyed hashes (HMAC) — never in clear. A new booking whose e-mail or phone gives the same key shows a warning on its
 * page (matchesForBooking) and on the dashboard (flaggedArrivals). Never shown to guests, owners or agents, never to
 * another organization (keys are derived per organization, every query filters on it). Entries still under an older
 * key (the salted SHA-256 of the first version, or a previous ACCESS_CODES_KEY) are found too and rewritten with the
 * current key when they match (rewriteKeys). Deleted after
 * guestFlagRetentionDays from the incident by the worker (purgeGuestFlags), or at once by an associé (one entry, or
 * every entry matching an e-mail or phone: the right to erasure). Audited with ids and counts only.
 */

const flagNotFound = () => new AppError(404, "NOT_FOUND", "Inscription introuvable.");

export interface GuestFlagView {
  id: string;
  category: GuestFlagCategory;
  /** Null when it can't be decrypted (unknown key). */
  note: string | null;
  incidentDate: Date;
  createdAt: Date;
  authorName: string | null;
  booking: { id: string; listingTitle: string; checkIn: Date; checkOut: Date; guestName: string | null } | null;
}

const flagSelect = {
  id: true,
  organizationId: true,
  category: true,
  noteEnc: true,
  incidentDate: true,
  createdAt: true,
  authorId: true,
  booking: { select: { id: true, checkIn: true, checkOut: true, guestName: true, guest: { select: { name: true } }, listing: { select: { title: true } } } },
} as const;

type FlagRow = { id: string; organizationId: string; category: GuestFlagCategory; noteEnc: string; incidentDate: Date; createdAt: Date; authorId: string; booking: { id: string; checkIn: Date; checkOut: Date; guestName: string | null; guest: { name: string } | null; listing: { title: string } } | null };

async function views(rows: FlagRow[]): Promise<GuestFlagView[]> {
  const authors = rows.length ? await db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.authorId))] } }, select: { id: true, name: true } }) : [];
  return rows.map((r) => {
    let note: string | null;
    try {
      note = decryptFlagNote(r.noteEnc, { organizationId: r.organizationId, flagId: r.id });
    } catch (e) {
      if (!(e instanceof SecretDecryptError)) throw e;
      note = null;
    }
    return {
      id: r.id,
      category: r.category,
      note,
      incidentDate: r.incidentDate,
      createdAt: r.createdAt,
      authorName: authors.find((a) => a.id === r.authorId)?.name ?? null,
      booking: r.booking && { id: r.booking.id, listingTitle: r.booking.listing.title, checkIn: r.booking.checkIn, checkOut: r.booking.checkOut, guestName: r.booking.guest?.name ?? r.booking.guestName },
    };
  });
}

export async function listGuestFlags(actor: Authorized): Promise<GuestFlagView[]> {
  const rows = await db.guestFlag.findMany({ where: { organizationId: actor.organizationId }, select: flagSelect, orderBy: [{ incidentDate: "desc" }, { id: "desc" }], take: 500 });
  return views(rows);
}

async function contactOf(organizationId: string, bookingId: string) {
  const b = await db.booking.findFirst({ where: { id: bookingId, organizationId }, select: { id: true, source: true, checkIn: true, checkOut: true, guestEmail: true, guestPhone: true, guest: { select: { email: true } } } });
  return b && { ...b, email: b.guestEmail ?? b.guest?.email ?? null, phone: b.guestPhone };
}

type KeyCandidates = { emailKeys: string[]; phoneKeys: string[] };

/** The where clause of the entries carrying one of the candidate keys. */
function keyFilter(c: KeyCandidates) {
  return [...(c.emailKeys.length ? [{ emailKey: { in: c.emailKeys } }] : []), ...(c.phoneKeys.length ? [{ phoneKey: { in: c.phoneKeys } }] : [])];
}

/** Candidate key → the current key of the same address (the first of its list). */
function currentKeys(list: KeyCandidates[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const c of list) for (const keys of [c.emailKeys, c.phoneKeys]) for (const k of keys) m.set(k, keys[0]);
  return m;
}

/** Rewrites matched entries still under an older key with the current one (no audit: the same guest, the same entry). */
async function rewriteKeys(organizationId: string, rows: { id: string; emailKey: string | null; phoneKey: string | null }[], current: Map<string, string>) {
  for (const r of rows) {
    const e = r.emailKey ? current.get(r.emailKey) : undefined;
    const p = r.phoneKey ? current.get(r.phoneKey) : undefined;
    const data = { ...(e && e !== r.emailKey && { emailKey: e }), ...(p && p !== r.phoneKey && { phoneKey: p }) };
    if (Object.keys(data).length) await db.guestFlag.updateMany({ where: { id: r.id, organizationId, emailKey: r.emailKey, phoneKey: r.phoneKey }, data });
  }
}

/** The entries matching a stay's guest (by e-mail or phone key), newest first; [] when the stay has no contact. */
export async function matchesForBooking(actor: Authorized, bookingId: string): Promise<GuestFlagView[]> {
  const b = await contactOf(actor.organizationId, bookingId);
  if (!b || b.source === "OWNER") return [];
  const k = guestFlagKeyCandidates(b, actor.organizationId);
  const or = keyFilter(k);
  if (!or.length) return [];
  const rows = await db.guestFlag.findMany({ where: { organizationId: actor.organizationId, OR: or }, select: { ...flagSelect, emailKey: true, phoneKey: true }, orderBy: [{ incidentDate: "desc" }, { id: "desc" }], take: 20 });
  await rewriteKeys(actor.organizationId, rows, currentKeys([k]));
  return views(rows);
}

/** Stays arriving from today on (the next `days`) whose guest matches an entry: booking ids, soonest first. */
export async function flaggedArrivals(organizationId: string, today = todayInTimeZone(MARRAKECH_TIMEZONE), days = 60): Promise<{ bookingId: string; listingTitle: string; checkIn: Date; guestName: string | null }[]> {
  const bookings = await db.booking.findMany({
    where: { organizationId, status: "CONFIRMED", source: { not: "OWNER" }, channelBlock: false, checkIn: { gte: today, lt: new Date(today.getTime() + days * 86_400_000) } },
    select: { id: true, checkIn: true, guestName: true, guestEmail: true, guestPhone: true, guest: { select: { name: true, email: true } }, listing: { select: { title: true } } },
    orderBy: [{ checkIn: "asc" }, { id: "asc" }],
    take: 2000,
  });
  const keyed = bookings.map((b) => ({ b, k: guestFlagKeyCandidates({ email: b.guestEmail ?? b.guest?.email ?? null, phone: b.guestPhone }, organizationId) }));
  const emailKeys = keyed.flatMap((x) => x.k.emailKeys);
  const phoneKeys = keyed.flatMap((x) => x.k.phoneKeys);
  if (!emailKeys.length && !phoneKeys.length) return [];
  const hits = await db.guestFlag.findMany({ where: { organizationId, OR: keyFilter({ emailKeys, phoneKeys }) }, select: { id: true, emailKey: true, phoneKey: true, bookingId: true } });
  await rewriteKeys(organizationId, hits, currentKeys(keyed.map((x) => x.k)));
  // A stay matches through an entry made from another stay (the flagged stay itself is not « a new booking »).
  return keyed
    .filter(({ b, k }) => hits.some((h) => h.bookingId !== b.id && ((h.emailKey && k.emailKeys.includes(h.emailKey)) || (h.phoneKey && k.phoneKeys.includes(h.phoneKey)))))
    .map(({ b }) => ({ bookingId: b.id, listingTitle: b.listing.title, checkIn: b.checkIn, guestName: b.guest?.name ?? b.guestName }));
}

export async function createGuestFlag(actor: Authorized, bookingId: string, input: GuestFlagInput): Promise<{ id: string }> {
  const { organizationId } = actor;
  const b = await contactOf(organizationId, bookingId);
  if (!b) throw new AppError(404, "NOT_FOUND", "Réservation introuvable.");
  if (b.source === "OWNER") throw new AppError(422, "OWNER_BLOCK", "Un blocage propriétaire n'a pas de voyageur.");
  const keys = guestFlagKeys(b, organizationId);
  if (!keys.emailKey && !keys.phoneKey) throw new AppError(422, "NO_CONTACT", "Cette réservation n'a ni e-mail ni téléphone : le voyageur ne pourrait pas être reconnu plus tard. Ajoutez d'abord un contact.");
  if (input.incidentDate.getTime() < b.checkIn.getTime()) throw new AppError(422, "BAD_DATE", "Date du fait : au plus tôt l'arrivée du séjour.");
  const id = randomUUID();
  return db.$transaction(async (tx) => {
    await tx.guestFlag.create({
      data: { id, organizationId, bookingId: b.id, category: input.category, noteEnc: encryptFlagNote(input.note, { organizationId, flagId: id }), ...keys, incidentDate: input.incidentDate, authorId: actor.user.id },
    });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "guest_flag.created", targetType: "guest_flag", targetId: id, details: { bookingId: b.id, keys: [keys.emailKey ? "email" : null, keys.phoneKey ? "phone" : null].filter(Boolean) as string[] } });
    return { id };
  });
}

export async function deleteGuestFlag(actor: Authorized, id: string): Promise<void> {
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    const f = await tx.guestFlag.findFirst({ where: { id, organizationId }, select: { id: true, bookingId: true } });
    if (!f) throw flagNotFound();
    await tx.guestFlag.delete({ where: { id } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "guest_flag.deleted", targetType: "guest_flag", targetId: id, details: { bookingId: f.bookingId } });
  });
}

/** Right to erasure: deletes every entry whose key matches the e-mail or phone typed (neither is kept). */
export async function eraseGuestFlags(actor: Authorized, contact: { email: string | null; phone: string | null }): Promise<{ deleted: number }> {
  const { organizationId } = actor;
  // Every key the guest's entries may carry (older ones included): erasure leaves none behind.
  const k = guestFlagKeyCandidates(contact, organizationId);
  const or = keyFilter(k);
  if (!or.length) throw new AppError(422, "NO_CONTACT", "Indiquez l'e-mail ou le téléphone du voyageur.");
  return db.$transaction(async (tx) => {
    const r = await tx.guestFlag.deleteMany({ where: { organizationId, OR: or } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "guest_flag.erasure_request", targetType: "organization", targetId: organizationId, details: { deleted: r.count, by: [k.emailKeys.length ? "email" : null, k.phoneKeys.length ? "phone" : null].filter(Boolean) as string[] } });
    return { deleted: r.count };
  });
}

export async function guestFlagRetention(organizationId: string): Promise<number> {
  return (await db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { guestFlagRetentionDays: true } })).guestFlagRetentionDays;
}

export async function setGuestFlagRetention(actor: Authorized, days: number): Promise<void> {
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    const o = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { guestFlagRetentionDays: true } });
    if (o.guestFlagRetentionDays === days) return;
    await tx.organization.update({ where: { id: organizationId }, data: { guestFlagRetentionDays: days } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "organization.guest_flag_retention_updated", targetType: "organization", targetId: organizationId, details: { from: o.guestFlagRetentionDays, to: days } });
  });
}

/**
 * The daily purge (worker job « guest-flags-purge »): for every organization, the entries whose incident is older than
 * its retention delay (Marrakech date). One audit entry per organization with something deleted (actor null).
 */
export async function purgeGuestFlags(opts: { today?: Date } = {}): Promise<{ organizations: number; deleted: number }> {
  const today = opts.today ?? todayInTimeZone(MARRAKECH_TIMEZONE);
  const orgs = await db.organization.findMany({ select: { id: true, guestFlagRetentionDays: true } });
  let deleted = 0;
  let organizations = 0;
  for (const o of orgs) {
    const cutoff = retentionCutoff(today, o.guestFlagRetentionDays);
    await db.$transaction(async (tx) => {
      const r = await tx.guestFlag.deleteMany({ where: { organizationId: o.id, incidentDate: { lt: cutoff } } });
      if (!r.count) return;
      deleted += r.count;
      organizations += 1;
      await recordAudit(tx, { organizationId: o.id, actorId: null, action: "guest_flag.purged", targetType: "organization", targetId: o.id, details: { deleted: r.count, retentionDays: o.guestFlagRetentionDays, before: cutoff.toISOString().slice(0, 10) } });
    });
  }
  return { organizations, deleted };
}
