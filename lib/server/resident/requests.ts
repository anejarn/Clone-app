import "server-only";
import { syncResidentFinance } from "@/lib/finance/post";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { ResidentRequestStatus, ResidentServiceKind, ServicePaymentMethod } from "@/lib/generated/prisma/enums";
import { isCoownerLocale } from "@/lib/i18n/coowner";
import { catalogueTotals, quoteTotals, quoteValid, type QuoteLineInput } from "@/lib/resident/quote";
import { MAX_DAYS_AHEAD, residentMayCancel, respectsLead } from "@/lib/resident/slots";
import { addDaysIso } from "@/lib/resident/plan";
import { canMove, residentCanCancel } from "@/lib/resident/status";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { membership, type CoownerViewer } from "../syndic/coowner";
import { settleOnStatement, type ApprovalNotice, notifyApprovalRequested } from "./billing";
import { dayOf, isoOf, ownerScope, requestNotFound, residentAudit, residentSettings, text, todayIso, type ResidentScope } from "./common";
import { dropResidentFiles, storePhotos } from "./files";
import { notifyPartnerJob, notifyResident, notifyStaff } from "./notify";
import { cancelResidentTask, newRequestId, upsertResidentTask } from "./tasks";
import { coownerScope } from "./views";

/**
 * Residents' requests (V2-6): what a resident asks from the portal (/copropriete/<id>/services) and what the
 * associés do with it (/admin/services-residents). Every write locks the request's row, checks the move
 * (lib/resident/status.ts), is audited in its transaction; e-mails go after the commit (notify.ts).
 *
 * A resident (COOWNER) acts only for their copropriétaire row of the copropriété named and only on a lot they own; a
 * request is theirs when its coproOwnerId is that row: anything else is « introuvable ». Since the V2 completion the
 * owner of a home the organization manages (OWNER, owner portal) asks the same services for their own homes: a request
 * is theirs when its ownerUserId is their account (ResidentScope, common.ts). The same functions serve both.
 */

export const MAX_GAS_QUANTITY = 10;
const PAYMENT_METHODS: readonly ServicePaymentMethod[] = ["CASH", "CARD", "BANK_TRANSFER", "OTHER"];

const stateError = () => new AppError(409, "REQUEST_STATE", "Cette demande a changé entre-temps : rechargez la page.");

interface LockedRequest {
  id: string;
  organizationId: string;
  coproprieteId: string | null;
  coproOwnerId: string | null;
  ownerUserId: string | null;
  listingId: string | null;
  billing: "DIRECT" | "OWNER_STATEMENT";
  kind: ResidentServiceKind;
  status: ResidentRequestStatus;
  title: string;
  partnerId: string | null;
  serviceDate: Date | null;
  startMinutes: number | null;
  endMinutes: number | null;
  offerId: string | null;
}

async function lockRequest(tx: Prisma.TransactionClient, organizationId: string, id: string, scope?: ResidentScope): Promise<LockedRequest> {
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw requestNotFound();
  const rows = await tx.$queryRaw<LockedRequest[]>`
    SELECT "id", "organizationId", "coproprieteId", "coproOwnerId", "ownerUserId", "listingId", "billing"::text AS "billing", "kind"::text AS "kind", "status"::text AS "status", "title", "partnerId", "serviceDate", "startMinutes", "endMinutes", "offerId"
    FROM "resident_requests" WHERE "id" = ${id} AND "organizationId" = ${organizationId} FOR UPDATE`;
  const r = rows[0];
  // Someone else's request (another copropriétaire, another copropriété, another owner) is « introuvable ».
  if (!r || (scope && !scope.owns(r))) throw requestNotFound();
  return r;
}

function move(r: LockedRequest, to: ResidentRequestStatus) {
  if (!canMove(r.status, to, r.kind)) throw stateError();
}

// ---------- Resident ----------

/** The resident's copropriétaire row of the copropriété and the lots they own there (any share). */
export async function residentLots(viewer: CoownerViewer, coproprieteId: string) {
  const m = await membership(viewer, coproprieteId);
  const lots = await db.coproLot.findMany({
    where: { coproprieteId, organizationId: viewer.organizationId, ownerships: { some: { ownerId: m.ownerId } } },
    select: { id: true, number: true, floor: true, type: true, building: { select: { name: true } } },
    orderBy: [{ number: "asc" }],
  });
  return { ownerId: m.ownerId, lots };
}

async function ownLot(viewer: CoownerViewer, coproprieteId: string, lotId: string) {
  const { ownerId, lots } = await residentLots(viewer, coproprieteId);
  if (!lots.some((l) => l.id === lotId)) throw new AppError(422, "INVALID_LOT", "Choisissez un de vos appartements.");
  return ownerId;
}

async function activeOffer(organizationId: string, offerId: string, kind: ResidentServiceKind) {
  const o = await db.residentOffer.findFirst({ where: { id: offerId, organizationId, kind, active: true }, select: { id: true, label: true, priceCents: true, costCents: true, durationMinutes: true, visitsPerMonth: true, checklist: true } });
  if (!o) throw new AppError(422, "INVALID_OFFER", "Choisissez un service du catalogue.");
  return o;
}

const frLabel = (v: unknown) => {
  const o = (v ?? {}) as { fr?: unknown };
  return (typeof o.fr === "string" ? o.fr : "").trim().slice(0, 160) || "Service";
};

/** The owner's homes the organization manages (the places an owner can ask a service for). */
export async function ownerHomes(viewer: { userId: string; organizationId: string }) {
  return db.listing.findMany({ where: { organizationId: viewer.organizationId, ownerId: viewer.userId, category: "HOME" }, select: { id: true, title: true, address: true, city: true }, orderBy: [{ title: "asc" }, { id: "asc" }] });
}

export interface ResidentRequestInput {
  kind: "MAINTENANCE" | "GAS" | "CLEANING";
  lotId: string;
  offerId: string;
  /** MAINTENANCE: the resident's own subject (optional; the category's name otherwise) and description. */
  subject?: string;
  description?: string;
  /** GAS: number of bottles. */
  quantity?: number;
  /** GAS, CLEANING: the day (yyyy-MM-dd) and the index of the organization's slot. */
  day?: string;
  slot?: number;
}

/**
 * A resident asks for a service for one of their apartments. MAINTENANCE: NEW, with a description and up to 6 photos,
 * waiting for a devis. GAS and CLEANING: priced by the catalogue, on a day and slot that respect the organization's
 * notice, SCHEDULED at once with their task (unassigned until an associé gives it to an agent).
 */
export async function createRequestAsResident(actor: Authorized, viewer: CoownerViewer, coproprieteId: string, input: ResidentRequestInput, photos: Uint8Array[] = [], locale = "fr", now = new Date()): Promise<{ id: string }> {
  const ownerId = await ownLot(viewer, coproprieteId, input.lotId);
  return createRequest(actor, viewer, { coproprieteId, lotId: input.lotId, coproOwnerId: ownerId }, input, photos, locale, now);
}

/**
 * The owner of a managed home asks for a service at that home (owner portal): the same request, devis and report as a
 * resident's; billed to the owner — directly, or deducted from their next statement if an associé chooses so for the
 * request (lib/server/resident/billing.ts). `input.lotId` is not used.
 */
export async function createRequestAsOwner(actor: Authorized, viewer: { userId: string; organizationId: string }, listingId: string, input: Omit<ResidentRequestInput, "lotId">, photos: Uint8Array[] = [], locale = "fr", now = new Date()): Promise<{ id: string }> {
  const homes = await ownerHomes(viewer);
  if (!homes.some((h) => h.id === listingId)) throw new AppError(422, "INVALID_LOT", "Choisissez un de vos logements.");
  return createRequest(actor, viewer, { listingId, ownerUserId: viewer.userId }, { ...input, lotId: "" }, photos, locale, now);
}

type RequestPlaceIds = { coproprieteId: string; lotId: string; coproOwnerId: string } | { listingId: string; ownerUserId: string };

async function createRequest(actor: Authorized, viewer: { userId: string; organizationId: string }, place: RequestPlaceIds, input: ResidentRequestInput, photos: Uint8Array[], locale: string, now: Date): Promise<{ id: string }> {
  const organizationId = viewer.organizationId;
  const offer = await activeOffer(organizationId, input.offerId, input.kind);
  const id = newRequestId();
  const base = { id, organizationId, ...place, requesterId: viewer.userId, kind: input.kind, offerId: offer.id, locale: isCoownerLocale(locale) ? locale : "fr" };
  let data: Prisma.ResidentRequestUncheckedCreateInput;
  let when: { day: string; start: number; end: number } | null = null;
  if (input.kind === "MAINTENANCE") {
    const description = text(input.description, 5, 4000, "Décrivez le problème (5 à 4000 caractères).");
    const subject = input.subject?.trim() ? text(input.subject, 3, 160, "Objet : 3 à 160 caractères.") : frLabel(offer.label);
    data = { ...base, title: subject, description, status: "NEW" };
  } else {
    if (photos.length) throw new AppError(422, "INVALID_FIELD", "Pas de photo pour ce service.");
    const settings = await residentSettings(organizationId);
    const day = input.day ?? "";
    const today = todayIso(now.getTime());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || isoOf(dayOf(day)) !== day || day < today || day > addDaysIso(today, MAX_DAYS_AHEAD)) throw new AppError(422, "INVALID_DAY", "Choisissez une date à venir.");
    const slot = Number.isSafeInteger(input.slot) ? settings.slots[input.slot!] : undefined;
    if (!slot) throw new AppError(422, "INVALID_SLOT", "Choisissez un créneau.");
    if (!respectsLead(day, slot.start, settings.leadHours, now)) throw new AppError(422, "TOO_SOON", `Réservez au moins ${settings.leadHours} h à l'avance.`);
    const quantity = input.kind === "GAS" ? (input.quantity ?? 0) : 1;
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_GAS_QUANTITY) throw new AppError(422, "INVALID_QUANTITY", "Quantité : 1 à 10.");
    const totals = catalogueTotals(offer.priceCents!, offer.costCents, quantity);
    const end = input.kind === "CLEANING" ? Math.min(1440, slot.start + (offer.durationMinutes ?? slot.end - slot.start)) : slot.end;
    when = { day, start: slot.start, end };
    data = {
      ...base,
      title: frLabel(offer.label),
      description: typeof input.description === "string" ? input.description.trim().slice(0, 4000) : "",
      status: "SCHEDULED",
      quantity,
      unitPriceCents: offer.priceCents,
      ...totals,
      serviceDate: dayOf(day),
      startMinutes: when.start,
      endMinutes: when.end,
      plannedAt: now,
    };
  }
  const files = await storePhotos(organizationId, id, photos, "REQUEST_PHOTO", viewer.userId);
  try {
    await db.$transaction(async (tx) => {
      await tx.residentRequest.create({ data });
      if (files.length) await tx.residentFile.createMany({ data: files });
      if (when) await upsertResidentTask(tx, organizationId, { id, kind: input.kind, title: data.title, offerChecklist: offer.checklist }, when, null, data.description || undefined);
      await residentAudit(tx, organizationId, actor.user.id, "resident.request_created", "resident_request", id, { kind: input.kind, ...("listingId" in place ? { listingId: place.listingId, byOwner: true } : { coproprieteId: place.coproprieteId, byResident: true }), photos: files.length });
    });
  } catch (e) {
    await dropResidentFiles(files.map((f) => f.fileKey));
    throw e;
  }
  await notifyResident(organizationId, id, when ? "scheduled" : "received");
  await notifyStaff(organizationId, id, "new");
  return { id };
}

/** The resident accepts the devis waiting for their answer (still valid): ACCEPTED, its totals become the request's. */
export async function acceptQuote(actor: Authorized, viewer: CoownerViewer, coproprieteId: string, requestId: string, quoteId: string, now = new Date()): Promise<void> {
  return acceptQuoteIn(actor, await coownerScope(viewer, coproprieteId), requestId, quoteId, now);
}

export async function acceptQuoteAsOwner(actor: Authorized, viewer: { userId: string; organizationId: string }, requestId: string, quoteId: string, now = new Date()): Promise<void> {
  return acceptQuoteIn(actor, ownerScope(viewer), requestId, quoteId, now);
}

async function acceptQuoteIn(actor: Authorized, viewer: ResidentScope, requestId: string, quoteId: string, now: Date): Promise<void> {
  await db.$transaction(async (tx) => {
    const r = await lockRequest(tx, viewer.organizationId, requestId, viewer);
    move(r, "ACCEPTED");
    const q = await tx.residentQuote.findFirst({ where: { id: quoteId, requestId: r.id, organizationId: viewer.organizationId, status: "SENT" } });
    if (!q) throw stateError();
    if (!quoteValid(isoOf(q.validUntil), todayIso(now.getTime()))) throw new AppError(409, "QUOTE_EXPIRED", "Ce devis a expiré.");
    await tx.residentQuote.update({ where: { id: q.id }, data: { status: "ACCEPTED", decidedAt: now } });
    await tx.residentRequest.update({ where: { id: r.id }, data: { status: "ACCEPTED", acceptedAt: now, saleTotalCents: q.totalCents, costTotalCents: q.costTotalCents, marginCents: q.marginCents } });
    await residentAudit(tx, viewer.organizationId, actor.user.id, "resident.quote_accepted", "resident_request", r.id, { quoteId: q.id, number: q.number, totalCents: q.totalCents });
  });
  await notifyStaff(viewer.organizationId, requestId, "accepted");
}

export async function declineQuote(actor: Authorized, viewer: CoownerViewer, coproprieteId: string, requestId: string, quoteId: string, now = new Date()): Promise<void> {
  return declineQuoteIn(actor, await coownerScope(viewer, coproprieteId), requestId, quoteId, now);
}

export async function declineQuoteAsOwner(actor: Authorized, viewer: { userId: string; organizationId: string }, requestId: string, quoteId: string, now = new Date()): Promise<void> {
  return declineQuoteIn(actor, ownerScope(viewer), requestId, quoteId, now);
}

async function declineQuoteIn(actor: Authorized, viewer: ResidentScope, requestId: string, quoteId: string, now: Date): Promise<void> {
  await db.$transaction(async (tx) => {
    const r = await lockRequest(tx, viewer.organizationId, requestId, viewer);
    move(r, "DECLINED");
    const q = await tx.residentQuote.findFirst({ where: { id: quoteId, requestId: r.id, organizationId: viewer.organizationId, status: "SENT" } });
    if (!q) throw stateError();
    await tx.residentQuote.update({ where: { id: q.id }, data: { status: "DECLINED", decidedAt: now } });
    await tx.residentRequest.update({ where: { id: r.id }, data: { status: "DECLINED", declinedAt: now } });
    await residentAudit(tx, viewer.organizationId, actor.user.id, "resident.quote_declined", "resident_request", r.id, { quoteId: q.id, number: q.number });
  });
  await notifyStaff(viewer.organizationId, requestId, "declined");
}

async function cancelLocked(tx: Prisma.TransactionClient, actorId: string, r: LockedRequest, reason: string | null, byResident: boolean, now: Date) {
  move(r, "CANCELLED");
  // V2-1: a request paid online is refunded first (Paiements), which puts it back to unpaid.
  const paid = await tx.residentRequest.findUnique({ where: { id: r.id }, select: { paidAt: true } });
  if (paid?.paidAt) throw new AppError(409, "PAID_ONLINE", "Cette demande est payée : remboursez d'abord le paiement (Paiements).");
  await tx.residentQuote.updateMany({ where: { requestId: r.id, organizationId: r.organizationId, status: "SENT" }, data: { status: "SUPERSEDED", decidedAt: now } });
  await tx.residentRequest.update({ where: { id: r.id }, data: { status: "CANCELLED", cancelledAt: now, cancelReason: reason } });
  await cancelResidentTask(tx, r.organizationId, r.id);
  await residentAudit(tx, r.organizationId, actorId, "resident.cancelled", "resident_request", r.id, { from: r.status, byResident, ...(reason && { reasonLength: reason.length }) });
}

/** The resident cancels: before a devis is accepted at any time; once scheduled, until the organization's notice. */
export async function cancelAsResident(actor: Authorized, viewer: CoownerViewer, coproprieteId: string, requestId: string, now = new Date()): Promise<void> {
  return cancelIn(await coownerScope(viewer, coproprieteId), requestId, now);
}

/** The owner cancels one of their requests, under the same rules as a resident. */
export async function cancelAsOwner(actor: Authorized, viewer: { userId: string; organizationId: string }, requestId: string, now = new Date()): Promise<void> {
  return cancelIn(ownerScope(viewer), requestId, now);
}

async function cancelIn(viewer: ResidentScope, requestId: string, now: Date): Promise<void> {
  const settings = await residentSettings(viewer.organizationId);
  await db.$transaction(async (tx) => {
    const r = await lockRequest(tx, viewer.organizationId, requestId, viewer);
    if (!residentCanCancel(r.status)) throw stateError();
    if (r.kind === "MONITORING") throw new AppError(409, "TOO_LATE", "Une visite de suivi s'arrête avec le suivi.");
    if (r.status === "SCHEDULED" && !residentMayCancel(r.serviceDate ? isoOf(r.serviceDate) : null, r.startMinutes, settings.cancelNoticeHours, now)) {
      throw new AppError(409, "TOO_LATE", "Il est trop tard pour annuler en ligne.");
    }
    await cancelLocked(tx, viewer.userId, r, null, true, now);
  });
  await notifyStaff(viewer.organizationId, requestId, "cancelled");
}

// ---------- Staff (associés) ----------

export interface QuoteInput {
  lines: QuoteLineInput[];
  /** yyyy-MM-dd; null: today + the organization's validity. */
  validUntil: string | null;
  note: string;
}

/** Sends a devis for a maintenance request (NEW, QUOTED: replaces the waiting one, DECLINED: a new proposal). */
export async function sendQuote(actor: Authorized, requestId: string, input: QuoteInput, now = new Date()): Promise<{ quoteId: string }> {
  const totals = quoteTotals(input.lines);
  if (!totals.ok) throw new AppError(422, "INVALID_QUOTE", totals.problem === "NEGATIVE_MARGIN" ? "Le coût dépasse le montant du devis : marge négative." : `Devis invalide (${totals.problem}${totals.line !== undefined ? `, ligne ${totals.line + 1}` : ""}).`);
  const note = text(input.note ?? "", 0, 2000, "Note : 2000 caractères au maximum.");
  const settings = await residentSettings(actor.organizationId);
  const today = todayIso(now.getTime());
  const validUntil = input.validUntil ?? addDaysIso(today, settings.quoteValidityDays);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil) || validUntil < today || validUntil > addDaysIso(today, 365)) throw new AppError(422, "INVALID_DAY", "Validité : aujourd'hui ou plus tard (un an au plus).");
  const q = await db.$transaction(async (tx) => {
    const r = await lockRequest(tx, actor.organizationId, requestId);
    move(r, "QUOTED");
    await tx.residentQuote.updateMany({ where: { requestId: r.id, organizationId: actor.organizationId, status: "SENT" }, data: { status: "SUPERSEDED", decidedAt: now } });
    const last = await tx.residentQuote.aggregate({ where: { requestId: r.id }, _max: { number: true } });
    const t = totals.totals;
    const quote = await tx.residentQuote.create({
      data: { organizationId: actor.organizationId, requestId: r.id, number: (last._max.number ?? 0) + 1, lines: t.lines as unknown as Prisma.InputJsonArray, totalCents: t.totalCents, costTotalCents: t.costTotalCents, marginCents: t.marginCents, validUntil: dayOf(validUntil), note, createdById: actor.user.id },
      select: { id: true, number: true },
    });
    await tx.residentRequest.update({ where: { id: r.id }, data: { status: "QUOTED", quotedAt: now, declinedAt: null, saleTotalCents: t.totalCents, costTotalCents: t.costTotalCents, marginCents: t.marginCents } });
    await residentAudit(tx, actor.organizationId, actor.user.id, "resident.quote_sent", "resident_request", r.id, { quoteId: quote.id, number: quote.number, totalCents: t.totalCents, marginCents: t.marginCents, lines: t.lines.length });
    return quote;
  });
  await notifyResident(actor.organizationId, requestId, "quote");
  return { quoteId: q.id };
}

export interface ScheduleInput {
  day: string;
  start: number;
  end: number;
  /** An agent (or associé) of the organization, null to leave it unassigned; ignored when a partner is given. */
  assigneeId: string | null;
  /** A partner of the organization who does the job (sees it in /partenaire); null: the team does it (a task). */
  partnerId: string | null;
}

/**
 * Plans the job (a devis accepted, or a request already scheduled: new day, other agent, other partner). With a
 * partner, the task (if any) is cancelled and the partner's accounts are told; otherwise the task is created or moved.
 */
export async function scheduleRequest(actor: Authorized, requestId: string, input: ScheduleInput, now = new Date()): Promise<void> {
  const today = todayIso(now.getTime());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.day) || input.day < today || input.day > addDaysIso(today, 730)) throw new AppError(422, "INVALID_DAY", "Choisissez aujourd'hui ou un jour à venir.");
  if (!Number.isSafeInteger(input.start) || !Number.isSafeInteger(input.end) || input.start < 0 || input.end > 1440 || input.end <= input.start) throw new AppError(422, "INVALID_TIME", "L'heure de fin doit être après l'heure de début.");
  let partnerChanged = false;
  await db.$transaction(async (tx) => {
    const r = await lockRequest(tx, actor.organizationId, requestId);
    move(r, "SCHEDULED");
    if (input.partnerId) {
      const p = await tx.partner.findFirst({ where: { id: input.partnerId, organizationId: actor.organizationId, active: true }, select: { id: true } });
      if (!p) throw new AppError(422, "INVALID_PARTNER", "Choisissez un partenaire actif.");
      await cancelResidentTask(tx, actor.organizationId, r.id);
    } else {
      const offer = r.offerId ? await tx.residentOffer.findUnique({ where: { id: r.offerId }, select: { checklist: true } }) : null;
      await upsertResidentTask(tx, actor.organizationId, { id: r.id, kind: r.kind, title: r.title, offerChecklist: offer?.checklist ?? [] }, input, input.assigneeId);
    }
    partnerChanged = !!input.partnerId && input.partnerId !== r.partnerId;
    await tx.residentRequest.update({ where: { id: r.id }, data: { status: "SCHEDULED", plannedAt: now, serviceDate: dayOf(input.day), startMinutes: input.start, endMinutes: input.end, partnerId: input.partnerId } });
    await residentAudit(tx, actor.organizationId, actor.user.id, "resident.scheduled", "resident_request", r.id, { from: r.status, day: input.day, start: input.start, end: input.end, assigneeId: input.partnerId ? null : input.assigneeId, partnerId: input.partnerId });
  });
  await notifyResident(actor.organizationId, requestId, "scheduled");
  if (partnerChanged) await notifyPartnerJob(actor.organizationId, requestId);
}

/** The team cancels a request not done yet (reason shown to the resident). */
export async function cancelAsStaff(actor: Authorized, requestId: string, reason: string, now = new Date()): Promise<void> {
  const why = text(reason, 0, 500, "Motif : 500 caractères au maximum.");
  await db.$transaction(async (tx) => cancelLocked(tx, actor.user.id, await lockRequest(tx, actor.organizationId, requestId), why || null, false, now));
  await notifyResident(actor.organizationId, requestId, "cancelled");
}

/**
 * Marks a partner's job done for them (a partner without an account, or who forgot): DONE, with the team's note and
 * photos; posted to the journal. A job of the team is finished from its task (Mes tâches).
 */
export async function completeAsStaff(actor: Authorized, requestId: string, note: string, photos: Uint8Array[] = [], now = new Date()): Promise<void> {
  const workNote = text(note, 0, 4000, "Observations : 4000 caractères au maximum.");
  const files = await storePhotos(actor.organizationId, requestId, photos, "WORK_PHOTO", actor.user.id);
  let notice: ApprovalNotice | null = null;
  try {
    await db.$transaction(async (tx) => {
      const r = await lockRequest(tx, actor.organizationId, requestId);
      move(r, "DONE");
      if (!r.partnerId) throw new AppError(409, "USE_TASK", "Cette intervention est faite par l'équipe : terminez sa tâche (Mes tâches).");
      if (files.length) await tx.residentFile.createMany({ data: files });
      await tx.residentRequest.update({ where: { id: r.id }, data: { status: "DONE", doneAt: now, ...(workNote && { workNote }) } });
      await syncResidentFinance(tx, r.id, actor.user.id);
      notice = await settleOnStatement(tx, actor.organizationId, actor.user.id, r.id);
      await residentAudit(tx, actor.organizationId, actor.user.id, "resident.done", "resident_request", r.id, { via: "staff", partnerId: r.partnerId, photos: files.length });
    });
  } catch (e) {
    await dropResidentFiles(files.map((f) => f.fileKey));
    throw e;
  }
  await notifyApprovalRequested(actor.organizationId, notice);
  await notifyResident(actor.organizationId, requestId, "done");
}

/** Records how the resident paid (on delivery, transfer…) a request done; no online payment (V2-1). */
export async function recordPayment(actor: Authorized, requestId: string, method: ServicePaymentMethod, now = new Date()): Promise<void> {
  if (!PAYMENT_METHODS.includes(method)) throw new AppError(422, "INVALID_FIELD", "Moyen de paiement invalide.");
  await db.$transaction(async (tx) => {
    const r = await lockRequest(tx, actor.organizationId, requestId);
    if (r.status !== "DONE") throw new AppError(409, "REQUEST_STATE", "Le paiement s'enregistre une fois la prestation réalisée.");
    if (r.billing === "OWNER_STATEMENT") throw new AppError(409, "ON_STATEMENT", "Ce service est déduit du relevé du propriétaire : aucun paiement direct à enregistrer.");
    await tx.residentRequest.update({ where: { id: r.id }, data: { paymentMethod: method, paidAt: now, paidById: actor.user.id } });
    await residentAudit(tx, actor.organizationId, actor.user.id, "resident.payment_recorded", "resident_request", r.id, { method });
  });
}

/** The team's internal note and the observations shown to the resident (the report). */
export async function updateNotes(actor: Authorized, requestId: string, input: { internalNote: string; workNote: string }): Promise<void> {
  const internalNote = text(input.internalNote, 0, 2000, "Note interne : 2000 caractères au maximum.");
  const workNote = text(input.workNote, 0, 4000, "Observations : 4000 caractères au maximum.");
  await db.$transaction(async (tx) => {
    const r = await lockRequest(tx, actor.organizationId, requestId);
    await tx.residentRequest.update({ where: { id: r.id }, data: { internalNote, workNote } });
    await residentAudit(tx, actor.organizationId, actor.user.id, "resident.note_updated", "resident_request", r.id, {});
  });
}

/**
 * How an owner's request is settled, chosen by an associé per request: DIRECT (paid on the spot, by transfer or online)
 * or OWNER_STATEMENT (deducted from the owner's next statement as a rebilled expense, with the owner's approval above
 * their threshold: billing.ts). Only for a request of a managed home's owner, not paid; once its expense is validated
 * (deducted), the choice no longer changes — reverse the expense in Finances first. Switching back to DIRECT removes an
 * expense still in draft (waiting for the owner, or refused). When the job is already done, choosing OWNER_STATEMENT
 * creates the expense at once.
 */
export async function setBilling(actor: Authorized, requestId: string, billing: "DIRECT" | "OWNER_STATEMENT"): Promise<void> {
  if (billing !== "DIRECT" && billing !== "OWNER_STATEMENT") throw new AppError(422, "INVALID_FIELD", "Mode de règlement invalide.");
  let notice: ApprovalNotice | null = null;
  await db.$transaction(async (tx) => {
    const r = await lockRequest(tx, actor.organizationId, requestId);
    if (!r.listingId) throw new AppError(422, "NOT_OWNER_REQUEST", "Seul le service demandé par le propriétaire d'un logement géré peut être déduit de son relevé.");
    if (r.status === "CANCELLED" || r.status === "DECLINED") throw stateError();
    const row = await tx.residentRequest.findUniqueOrThrow({ where: { id: r.id }, select: { paidAt: true, expenseId: true } });
    if (row.paidAt) throw new AppError(409, "ALREADY_PAID", "Cette demande est déjà payée.");
    if (billing === r.billing) return;
    if (row.expenseId) {
      const e = await tx.expense.findFirst({ where: { id: row.expenseId, organizationId: actor.organizationId }, select: { id: true, status: true, amountCents: true, listingId: true } });
      if (e?.status === "VALIDATED") throw new AppError(409, "ON_STATEMENT", "Ce service est déjà déduit du relevé : contre-passez d'abord sa dépense (Finances → Dépenses).");
      if (e?.status === "DRAFT") {
        await tx.expense.delete({ where: { id: e.id } });
        await residentAudit(tx, actor.organizationId, actor.user.id, "expense.deleted", "expense", e.id, { listingId: e.listingId, amountCents: e.amountCents, residentRequestId: r.id });
      }
    }
    await tx.residentRequest.update({ where: { id: r.id }, data: { billing, expenseId: null } });
    await residentAudit(tx, actor.organizationId, actor.user.id, "resident.billing_set", "resident_request", r.id, { from: r.billing, to: billing });
    if (billing === "OWNER_STATEMENT") notice = await settleOnStatement(tx, actor.organizationId, actor.user.id, r.id);
  });
  await notifyApprovalRequested(actor.organizationId, notice);
}
