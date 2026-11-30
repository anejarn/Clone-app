import "server-only";
import { randomBytes } from "node:crypto";
import { isoDay } from "@/lib/admin/calendar";
import { signatureContext } from "@/lib/checkin/crypto";
import { checkinCounts, parseArrivalTime, type CheckinCounts, type CountProblem } from "@/lib/checkin/form";
import { normalizeRulesText, parseSignature, rulesHash, signatureEvidence } from "@/lib/checkin/signature";
import { checkinStatus, type CheckinStatus } from "@/lib/checkin/status";
import { checkinClosesAt, checkinPhase, type CheckinPhase } from "@/lib/checkin/window";
import { identityToValues, parseTravelerFormCoded, TRAVELER_LIMITS, travelerName, type TravelerFieldCodes, type TravelerIdentity } from "@/lib/declarations/traveler-form";
import { guestDate } from "@/lib/i18n/format";
import type { Prisma } from "@/lib/generated/prisma/client";
import { localeDir, negotiateLocale, type GuestLocale } from "@/lib/i18n/locales";
import { pickTranslated } from "@/lib/i18n/localized";
import { formatTimeOfDay, localDayAndMinutes } from "@/lib/operations/schedule";
import { decryptIdentity, encryptIdentity } from "@/lib/secrets/identity";
import { fileStorage } from "@/lib/storage";
import { MAX_PHOTO_BYTES, sniffImageType } from "@/lib/storage/images";
import { recordAudit } from "../audit";
import { db } from "../db";
import { refreshBookingTax } from "../declarations/tax";
import { lockBooking, putEncryptedDocument, travelerCtx } from "../declarations/travelers";
import { resolveGuideLink } from "../guide/guest";
import { RateLimiter } from "../rate-limit";

/**
 * The guest's online check-in (Lot 9a), /guide/<token>/enregistrement: no account, the welcome guide's secret link is
 * the key (lib/server/guide/guest.ts resolves it: unknown, revoked, cancelled, owner block, too old = unavailable).
 * The guest types a Lot 5 fiche per traveller (same fields, same validation, same encryption: travelers rows marked
 * submittedOnline), photographs each adult's document (images only, encrypted before lib/storage), gives an estimated
 * arrival time and signs the house rules (./signature evidence encrypted, the signed text and its hash in clear).
 *
 * Window (lib/checkin/window.ts): from the link until the end of the arrival day (Marrakech), until a team member
 * validates (lib/server/checkin/team.ts); the guest edits and deletes only their own fiches not yet validated, never
 * sees the team's fiches nor any document photo (only how many). Any change after sending puts the check-in back « en
 * cours » until sent again. The taxe de séjour follows every change (provisional until the team closes it).
 *
 * Abuse: per client 40 writes / 10 min, per stay 120 writes / hour and 30 uploads / hour (on top of the guide link's
 * failed-lookup limit), 5 MB a photo (and the server action's 6 MB body limit), 4 photos a fiche, never more fiches than
 * guests booked. The token is never logged nor audited; the audit holds ids, counts and outcomes, never a value.
 * The guest reading their own fiches back is not audited (they are the data subject); every team reading is (Lot 5).
 */

export const checkinClientLimiter = new RateLimiter(40, 10 * 60_000);
export const checkinStayLimiter = new RateLimiter(120, 60 * 60_000);
export const checkinUploadLimiter = new RateLimiter(30, 60 * 60_000);

export type GuestCheckinError =
  | "unavailable"
  | "closed"
  | "locked"
  | "rateLimited"
  | "tooMany"
  | "notFound"
  | "hasMinors"
  | "documentType"
  | "documentSize"
  | "tooManyDocuments"
  | "documentMissing";

export interface GuestContext {
  now?: Date;
  /** The client's address (rate limit, hashed in the signature evidence); none = not limited per client. */
  client?: string;
  userAgent?: string | null;
  locale: GuestLocale;
}

export interface GuestFiche {
  id: string;
  name: string;
  isMinor: boolean;
  guardianId: string | null;
  documents: { id: string }[];
  /** The fiche's fields, while the guest may still change them; null after. */
  values: Record<string, string> | null;
}

export interface GuestCheckin {
  locale: GuestLocale;
  dir: "ltr" | "rtl";
  phase: CheckinPhase;
  status: CheckinStatus;
  /** Last day the form is open, JJ/MM/AAAA. */
  closesOn: string;
  listingTitle: string;
  stay: { checkIn: string; checkOut: string; checkInIso: string; checkOutIso: string; arrivalFrom: string };
  counts: CheckinCounts;
  teamFiches: number;
  fiches: GuestFiche[];
  arrivalTime: string | null;
  rules: { lines: string[] };
  signed: { date: string; time: string } | null;
  submitted: { date: string; time: string } | null;
  retentionDays: number;
}

const ficheSelect = {
  id: true,
  identityEnc: true,
  isMinor: true,
  guardianId: true,
  submittedOnline: true,
  verifiedAt: true,
  _count: { select: { documents: true } },
} satisfies Prisma.TravelerSelect;

type Resolved = NonNullable<Awaited<ReturnType<typeof resolveGuideLink>>>;

interface Opened {
  resolved: Resolved;
  organizationId: string;
  bookingId: string;
  timeZone: string;
  closesAt: Date;
  booked: { adults: number; children: number; infants: number };
  checkin: { submittedAt: Date | null; validatedAt: Date | null; arrivalMinutes: number | null; signedAt: Date | null } | null;
  retentionDays: number;
  phase: CheckinPhase;
}

/** The link's stay and its check-in at `now`; null when the link opens nothing. */
async function openCheckin(token: unknown, now: Date, client?: string): Promise<Opened | null> {
  const resolved = await resolveGuideLink(token, now, client);
  if (!resolved) return null;
  const organizationId = resolved.link.organizationId;
  const bookingId = resolved.booking.id;
  const [b, checkin] = await Promise.all([
    db.booking.findFirstOrThrow({ where: { id: bookingId, organizationId }, select: { adults: true, children: true, infants: true, organization: { select: { identityRetentionDays: true } } } }),
    db.onlineCheckin.findFirst({ where: { bookingId, organizationId }, select: { submittedAt: true, validatedAt: true, arrivalMinutes: true, signedAt: true } }),
  ]);
  const timeZone = resolved.booking.listing.place.timezone;
  const closesAt = checkinClosesAt(resolved.booking.checkIn, timeZone);
  return {
    resolved,
    organizationId,
    bookingId,
    timeZone,
    closesAt,
    booked: { adults: b.adults, children: b.children, infants: b.infants },
    checkin,
    retentionDays: b.organization.identityRetentionDays,
    phase: checkinPhase({ validated: !!checkin?.validatedAt, cancelled: resolved.booking.status !== "CONFIRMED", closesAt, now }),
  };
}

/** The house rules as the guest reads them in the guide (French from the fiche, else the guide's translation). */
async function rulesFor(o: Opened, locale: GuestLocale): Promise<{ text: string; locale: GuestLocale }> {
  const l = o.resolved.booking.listing;
  if (locale === "fr") return { text: normalizeRulesText(l.houseRules), locale: "fr" };
  const guide = await db.listingGuide.findUnique({ where: { listingId: l.id }, select: { houseRulesTranslations: true } });
  // The language itself, else English, else the French fiche.
  const picked = pickTranslated(l.houseRules, guide?.houseRulesTranslations, locale);
  return { text: normalizeRulesText(picked.text), locale: picked.locale };
}

const at = (d: Date, tz: string, locale: GuestLocale) => {
  const local = localDayAndMinutes(d, tz);
  return { date: guestDate(local.day, locale), time: formatTimeOfDay(local.minutes) };
};

export interface CheckinRequest {
  lang?: string | string[] | null;
  acceptLanguage?: string | null;
  client?: string;
  now?: Date;
}

/** The check-in page's payload, built field by field; null when the link opens nothing. */
export async function getGuestCheckin(token: unknown, req: CheckinRequest = {}): Promise<GuestCheckin | null> {
  const now = req.now ?? new Date();
  const o = await openCheckin(token, now, req.client);
  if (!o) return null;
  const b = o.resolved.booking;
  const locale = negotiateLocale({ query: req.lang, preferred: b.guestLocale, acceptLanguage: req.acceptLanguage });
  const rows = await db.traveler.findMany({
    where: { bookingId: o.bookingId, organizationId: o.organizationId },
    select: { ...ficheSelect, documents: { select: { id: true }, orderBy: { createdAt: "asc" } } },
    orderBy: [{ isMinor: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  const own = rows.filter((r) => r.submittedOnline);
  const editable = o.phase === "OPEN";
  const fiches: GuestFiche[] = own.map((r) => {
    const identity = decryptIdentity<TravelerIdentity>(r.identityEnc, travelerCtx(o.organizationId, o.bookingId, r.id));
    return {
      id: r.id,
      name: travelerName(identity),
      isMinor: r.isMinor,
      guardianId: r.guardianId,
      documents: r.documents,
      values: editable && !r.verifiedAt ? identityToValues(identity, r.guardianId) : null,
    };
  });
  const rules = await rulesFor(o, locale);
  const full = await db.onlineCheckin.findFirst({ where: { bookingId: o.bookingId, organizationId: o.organizationId }, select: { submittedAt: true, signedAt: true } });
  return {
    locale,
    dir: localeDir(locale),
    phase: o.phase,
    status: checkinStatus(o.checkin),
    closesOn: guestDate(b.checkIn, locale),
    listingTitle: b.listing.title,
    stay: {
      checkIn: guestDate(b.checkIn, locale),
      checkOut: guestDate(b.checkOut, locale),
      checkInIso: isoDay(b.checkIn),
      checkOutIso: isoDay(b.checkOut),
      arrivalFrom: formatTimeOfDay(o.resolved.times.checkInMinutes),
    },
    counts: checkinCounts(o.booked, rows.map((r) => ({ isMinor: r.isMinor, submittedOnline: r.submittedOnline, documents: r._count.documents }))),
    teamFiches: rows.length - own.length,
    fiches,
    arrivalTime: o.checkin?.arrivalMinutes != null ? formatTimeOfDay(o.checkin.arrivalMinutes) : null,
    rules: { lines: rules.text ? rules.text.split("\n") : [] },
    signed: full?.signedAt ? at(full.signedAt, o.timeZone, locale) : null,
    submitted: full?.submittedAt ? at(full.submittedAt, o.timeZone, locale) : null,
    retentionDays: o.retentionDays,
  };
}

// ---------- Writes ----------

type Gate = { ok: true; o: Opened } | { ok: false; code: GuestCheckinError };

/** Rate limits, the link, the window: what every write checks first. */
async function gate(token: unknown, ctx: GuestContext, now: Date): Promise<Gate> {
  if (ctx.client && !checkinClientLimiter.take(ctx.client, now.getTime())) return { ok: false, code: "rateLimited" };
  const o = await openCheckin(token, now, ctx.client);
  if (!o) return { ok: false, code: "unavailable" };
  if (o.phase === "VALIDATED") return { ok: false, code: "locked" };
  if (o.phase === "CLOSED") return { ok: false, code: "closed" };
  if (!checkinStayLimiter.take(o.bookingId, now.getTime())) return { ok: false, code: "rateLimited" };
  return { ok: true, o };
}

/** In the write's transaction, after the booking's lock: still open (the team may have validated meanwhile). */
async function stillOpen(tx: Prisma.TransactionClient, o: Opened): Promise<GuestCheckinError | null> {
  const b = await tx.booking.findFirst({ where: { id: o.bookingId, organizationId: o.organizationId }, select: { status: true } });
  if (!b || b.status !== "CONFIRMED") return "closed";
  const c = await tx.onlineCheckin.findFirst({ where: { bookingId: o.bookingId, organizationId: o.organizationId }, select: { validatedAt: true } });
  return c?.validatedAt ? "locked" : null;
}

/** Creates the check-in row at the first save; any change puts a sent check-in back « en cours ». */
async function touch(tx: Prisma.TransactionClient, o: Opened, locale: GuestLocale): Promise<boolean> {
  const existing = await tx.onlineCheckin.findFirst({ where: { bookingId: o.bookingId, organizationId: o.organizationId }, select: { submittedAt: true } });
  if (!existing) {
    await tx.onlineCheckin.create({ data: { bookingId: o.bookingId, organizationId: o.organizationId, locale } });
    return true;
  }
  await tx.onlineCheckin.update({ where: { bookingId: o.bookingId }, data: { locale, ...(existing.submittedAt && { submittedAt: null }) } });
  return false;
}

function audit(tx: Prisma.TransactionClient, o: Opened, action: "checkin.started" | "checkin.traveler_added" | "checkin.traveler_updated" | "checkin.traveler_deleted" | "checkin.document_added" | "checkin.document_deleted" | "checkin.submitted", details: Record<string, unknown>) {
  return recordAudit(tx, { organizationId: o.organizationId, actorId: null, action, targetType: "booking", targetId: o.bookingId, details: { via: "online", ...details } });
}

export type SaveFicheResult = { ok: true; id: string; documentError?: GuestCheckinError } | { ok: false; code: GuestCheckinError } | { ok: false; code: "form"; errors: TravelerFieldCodes };

/** Adds (ficheId null) or changes one of the guest's own fiches; optionally with a first document photo. */
export async function saveGuestFiche(token: unknown, ficheId: string | null, values: Record<string, string>, document: Uint8Array | null, ctx: GuestContext): Promise<SaveFicheResult> {
  const now = ctx.now ?? new Date();
  const docCheck = document && document.byteLength ? checkGuestDocument(document) : null;
  if (docCheck && !docCheck.ok) return { ok: false, code: docCheck.code };
  const g = await gate(token, ctx, now);
  if (!g.ok) return g;
  const { o } = g;
  // Arrival and departure are the stay's (the guest doesn't type them).
  const parsed = parseTravelerFormCoded({ ...values, arrivalDate: "", departureDate: "" }, { checkIn: isoDay(o.resolved.booking.checkIn), checkOut: isoDay(o.resolved.booking.checkOut) });
  if (!parsed.ok) return { ok: false, code: "form", errors: parsed.errors };
  const { identity, isMinor, guardianId } = parsed;
  const { organizationId, bookingId } = o;

  const result = await db.$transaction(async (tx): Promise<SaveFicheResult> => {
    await lockBooking(tx, organizationId, bookingId);
    const blocked = await stillOpen(tx, o);
    if (blocked) return { ok: false, code: blocked };
    if (guardianId) {
      const gd = await tx.traveler.findFirst({ where: { id: guardianId, bookingId, organizationId, isMinor: false }, select: { id: true } });
      if (!gd || gd.id === ficheId) return { ok: false, code: "form", errors: { guardianId: { code: "guardianNotAdult" } } };
    }
    let id: string;
    if (ficheId) {
      const existing = await tx.traveler.findFirst({ where: { id: ficheId, bookingId, organizationId, submittedOnline: true, verifiedAt: null }, select: { id: true, _count: { select: { minors: true } } } });
      if (!existing) return { ok: false, code: "notFound" };
      if (isMinor && existing._count.minors > 0) return { ok: false, code: "form", errors: { birthDate: { code: "guardianOfMinors" } } };
      id = existing.id;
      await tx.traveler.update({ where: { id }, data: { identityEnc: encryptIdentity(identity, travelerCtx(organizationId, bookingId, id)), isMinor, guardianId, updatedById: null } });
    } else {
      const rows = await tx.traveler.findMany({ where: { bookingId, organizationId }, select: { isMinor: true, submittedOnline: true, _count: { select: { documents: true } } } });
      const counts = checkinCounts(o.booked, rows.map((r) => ({ isMinor: r.isMinor, submittedOnline: r.submittedOnline, documents: r._count.documents })));
      if (!counts.canAdd || rows.length >= TRAVELER_LIMITS.travelersPerBooking) return { ok: false, code: "tooMany" };
      id = `trv${randomBytes(12).toString("hex")}`;
      await tx.traveler.create({
        data: { id, organizationId, bookingId, identityEnc: encryptIdentity(identity, travelerCtx(organizationId, bookingId, id)), isMinor, guardianId, submittedOnline: true, createdById: null, updatedById: null },
      });
    }
    if (await touch(tx, o, ctx.locale)) await audit(tx, o, "checkin.started", {});
    await refreshBookingTax(tx, organizationId, bookingId, null);
    await audit(tx, o, ficheId ? "checkin.traveler_updated" : "checkin.traveler_added", { travelerId: id, minor: isMinor });
    return { ok: true, id };
  });
  if (!result.ok || !document || !docCheck?.ok) return result;
  const added = await storeGuestDocument(o, result.id, document, docCheck.type, now, ctx.locale);
  return added.ok ? result : { ok: true, id: result.id, documentError: added.code };
}

export async function deleteGuestFiche(token: unknown, ficheId: string, ctx: GuestContext): Promise<{ ok: true } | { ok: false; code: GuestCheckinError }> {
  const now = ctx.now ?? new Date();
  const g = await gate(token, ctx, now);
  if (!g.ok) return g;
  const { o } = g;
  const r = await db.$transaction(async (tx): Promise<{ ok: true; keys: string[] } | { ok: false; code: GuestCheckinError }> => {
    await lockBooking(tx, o.organizationId, o.bookingId);
    const blocked = await stillOpen(tx, o);
    if (blocked) return { ok: false, code: blocked };
    const t = await tx.traveler.findFirst({
      where: { id: ficheId, bookingId: o.bookingId, organizationId: o.organizationId, submittedOnline: true, verifiedAt: null },
      select: { id: true, isMinor: true, _count: { select: { minors: true } }, documents: { select: { storageKey: true } } },
    });
    if (!t) return { ok: false, code: "notFound" };
    if (t._count.minors > 0) return { ok: false, code: "hasMinors" };
    await tx.traveler.delete({ where: { id: t.id } });
    await touch(tx, o, ctx.locale);
    await refreshBookingTax(tx, o.organizationId, o.bookingId, null);
    await audit(tx, o, "checkin.traveler_deleted", { travelerId: t.id, minor: t.isMinor, documents: t.documents.length });
    return { ok: true, keys: t.documents.map((d) => d.storageKey) };
  });
  if (!r.ok) return r;
  for (const k of r.keys) await fileStorage().delete(k).catch((e) => console.error(`identity document ${k} not deleted: ${(e as Error).message}`));
  return { ok: true };
}

// ---------- Document photos ----------

type ImageType = "image/jpeg" | "image/png" | "image/webp";

/** Images only for the guest (no PDF), 5 MB at most, by their first bytes. */
export function checkGuestDocument(bytes: Uint8Array): { ok: true; type: ImageType } | { ok: false; code: "documentType" | "documentSize" } {
  if (bytes.byteLength > MAX_PHOTO_BYTES) return { ok: false, code: "documentSize" };
  const type = sniffImageType(bytes);
  return type ? { ok: true, type } : { ok: false, code: "documentType" };
}

async function storeGuestDocument(o: Opened, travelerId: string, bytes: Uint8Array, type: ImageType, now: Date, locale: GuestLocale): Promise<{ ok: true; id: string } | { ok: false; code: GuestCheckinError }> {
  if (!checkinUploadLimiter.take(o.bookingId, now.getTime())) return { ok: false, code: "rateLimited" };
  const storageKey = await putEncryptedDocument(o.organizationId, o.bookingId, travelerId, bytes);
  try {
    const r = await db.$transaction(async (tx): Promise<{ ok: true; id: string } | { ok: false; code: GuestCheckinError }> => {
      await lockBooking(tx, o.organizationId, o.bookingId);
      const blocked = await stillOpen(tx, o);
      if (blocked) return { ok: false, code: blocked };
      const t = await tx.traveler.findFirst({ where: { id: travelerId, bookingId: o.bookingId, organizationId: o.organizationId, submittedOnline: true, verifiedAt: null }, select: { id: true, _count: { select: { documents: true } } } });
      if (!t) return { ok: false, code: "notFound" };
      if (t._count.documents >= TRAVELER_LIMITS.documentsPerTraveler) return { ok: false, code: "tooManyDocuments" };
      const doc = await tx.travelerDocument.create({ data: { organizationId: o.organizationId, travelerId: t.id, storageKey, contentType: type, byteSize: bytes.byteLength, uploadedById: null }, select: { id: true } });
      await touch(tx, o, locale);
      await audit(tx, o, "checkin.document_added", { travelerId: t.id, documentId: doc.id });
      return { ok: true, id: doc.id };
    });
    if (!r.ok) await fileStorage().delete(storageKey).catch(() => {});
    return r;
  } catch (e) {
    await fileStorage().delete(storageKey).catch(() => {});
    throw e;
  }
}

/** One more photo of a fiche's document (recto, verso…). */
export async function addGuestDocument(token: unknown, ficheId: string, bytes: Uint8Array, ctx: GuestContext): Promise<{ ok: true; id: string } | { ok: false; code: GuestCheckinError }> {
  const now = ctx.now ?? new Date();
  if (!bytes.byteLength) return { ok: false, code: "documentMissing" };
  const check = checkGuestDocument(bytes);
  if (!check.ok) return check;
  const g = await gate(token, ctx, now);
  if (!g.ok) return g;
  return storeGuestDocument(g.o, ficheId, bytes, check.type, now, ctx.locale);
}

export async function deleteGuestDocument(token: unknown, documentId: string, ctx: GuestContext): Promise<{ ok: true } | { ok: false; code: GuestCheckinError }> {
  const now = ctx.now ?? new Date();
  const g = await gate(token, ctx, now);
  if (!g.ok) return g;
  const { o } = g;
  const r = await db.$transaction(async (tx): Promise<{ ok: true; key: string } | { ok: false; code: GuestCheckinError }> => {
    await lockBooking(tx, o.organizationId, o.bookingId);
    const blocked = await stillOpen(tx, o);
    if (blocked) return { ok: false, code: blocked };
    const d = await tx.travelerDocument.findFirst({
      where: { id: documentId, organizationId: o.organizationId, traveler: { bookingId: o.bookingId, submittedOnline: true, verifiedAt: null } },
      select: { id: true, storageKey: true, travelerId: true },
    });
    if (!d) return { ok: false, code: "notFound" };
    await tx.travelerDocument.delete({ where: { id: d.id } });
    await touch(tx, o, ctx.locale);
    await audit(tx, o, "checkin.document_deleted", { travelerId: d.travelerId, documentId: d.id });
    return { ok: true, key: d.storageKey };
  });
  if (!r.ok) return r;
  await fileStorage().delete(r.key).catch((e) => console.error(`identity document ${r.key} not deleted: ${(e as Error).message}`));
  return { ok: true };
}

// ---------- Sending ----------

export type SubmitErrorField = "arrivalTime" | "accept" | "fullName";
export type SubmitResult =
  | { ok: true }
  | { ok: false; code: GuestCheckinError }
  | { ok: false; code: "form"; fields: Partial<Record<SubmitErrorField, "arrivalTime" | "accept" | "signatureName">>; problems: CountProblem[]; adultsExpected: number };

/**
 * Sends the check-in: an arrival time, the house rules signed (box ticked, full name typed) and the fiches complete for
 * the booking (lib/checkin/form.ts). Records the signed text, its hash and the encrypted evidence; the team then sees
 * « Reçu — à vérifier ».
 */
export async function submitGuestCheckin(token: unknown, values: Record<string, string>, ctx: GuestContext): Promise<SubmitResult> {
  const now = ctx.now ?? new Date();
  const g = await gate(token, ctx, now);
  if (!g.ok) return g;
  const { o } = g;
  const fields: Partial<Record<SubmitErrorField, "arrivalTime" | "accept" | "signatureName">> = {};
  const arrival = parseArrivalTime(values.arrivalTime);
  if (!arrival.ok) fields.arrivalTime = "arrivalTime";
  const sig = parseSignature(values);
  if (!sig.ok) {
    if (sig.errors.accept) fields.accept = "accept";
    if (sig.errors.fullName) fields.fullName = "signatureName";
  }
  const rules = await rulesFor(o, ctx.locale);
  return db.$transaction(async (tx): Promise<SubmitResult> => {
    await lockBooking(tx, o.organizationId, o.bookingId);
    const blocked = await stillOpen(tx, o);
    if (blocked) return { ok: false, code: blocked };
    const rows = await tx.traveler.findMany({ where: { bookingId: o.bookingId, organizationId: o.organizationId }, select: { isMinor: true, submittedOnline: true, _count: { select: { documents: true } } } });
    const counts = checkinCounts(o.booked, rows.map((r) => ({ isMinor: r.isMinor, submittedOnline: r.submittedOnline, documents: r._count.documents })));
    if (!arrival.ok || !sig.ok || counts.problems.length) return { ok: false, code: "form", fields, problems: counts.problems, adultsExpected: counts.adultsExpected };
    const evidence = signatureEvidence({ bookingId: o.bookingId, fullName: sig.fullName, ip: ctx.client, userAgent: ctx.userAgent, signedAt: now });
    const data = {
      arrivalMinutes: arrival.minutes,
      locale: ctx.locale,
      rulesText: rules.text,
      rulesLocale: rules.locale,
      rulesHash: rulesHash(rules.text),
      signedAt: now,
      signatureEnc: encryptIdentity(evidence, signatureContext(o.organizationId, o.bookingId)),
      submittedAt: now,
    };
    const existing = await tx.onlineCheckin.findFirst({ where: { bookingId: o.bookingId, organizationId: o.organizationId }, select: { bookingId: true } });
    if (existing) await tx.onlineCheckin.update({ where: { bookingId: o.bookingId }, data });
    else await tx.onlineCheckin.create({ data: { bookingId: o.bookingId, organizationId: o.organizationId, ...data } });
    await audit(tx, o, "checkin.submitted", { travelers: rows.length, minors: rows.filter((r) => r.isMinor).length, rulesHash: data.rulesHash, rulesLocale: rules.locale, arrivalMinutes: arrival.minutes });
    return { ok: true };
  });
}
