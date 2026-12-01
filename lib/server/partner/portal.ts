import "server-only";
import { checkMove, requestReference } from "@/lib/concierge/catalog";
import { readServiceOptions } from "@/lib/concierge/form";
import { isMonth, localMonth, monthWindow } from "@/lib/finance/months";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { ServiceCategory, ServicePricingModel, ServiceRequestStatus } from "@/lib/generated/prisma/enums";
import { pickLocalized } from "@/lib/i18n/localized";
import type { GuestLocale } from "@/lib/i18n/locales";
import { residentReference } from "@/lib/resident/status";
import { buildPartnerStatement, summarizeByMonth, totalDue, type PartnerMonthSummary, type PartnerStatement, type PartnerStatementRow } from "@/lib/partner/statement";
import type { PartnerViewer } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { applyStatusMove, lockRequestRow } from "../concierge/requests";

/**
 * The partner portal (V2-2, /partenaire): what a partner's account sees and does. Every function takes the viewer
 * (requirePartnerPage / requirePartnerAction, lib/server/authz.ts) and every query is confined twice: to the
 * organization (row-level security: the request is bound to it by checkAccess, and every where names it) and to the
 * partner (every where names viewer.partnerId; a request of another partner or organization is « introuvable », like an
 * unknown id). Only the requests assigned to the partner are shown (sent to them: sentAt set), never a new one the
 * organization hasn't decided on yet.
 *
 * What a partner sees: the service, when, where (the home's address: the meeting point), how many, the options, the
 * guest's first name and note, their own price (the partner's price) and whether it was paid. Never the guest's
 * full name, e-mail or phone (unless an associé shared the phone for this request: guestPhoneShared), the
 * organization's sale price or margin, the booking's amounts, another partner's anything. The selects below are
 * explicit, so nothing else leaves the database.
 */

const notFound = () => new AppError(404, "NOT_FOUND", "Demande introuvable.");

/** The statuses a partner sees: assigned to them, then what became of it. */
const VISIBLE: ServiceRequestStatus[] = ["SENT_TO_PARTNER", "CONFIRMED", "DONE", "REFUSED", "CANCELLED"];

const where = (v: PartnerViewer): Prisma.ServiceRequestWhereInput => ({ organizationId: v.organizationId, partnerId: v.partnerId, status: { in: VISIBLE }, sentAt: { not: null } });

const select = {
  id: true,
  status: true,
  serviceDate: true,
  startMinutes: true,
  persons: true,
  quantity: true,
  titleSnapshot: true,
  category: true,
  pricingModel: true,
  options: true,
  guestNote: true,
  guestPhoneShared: true,
  contactPhone: true,
  partnerTotalCents: true,
  partnerPaidAt: true,
  refusalReason: true,
  sentAt: true,
  confirmedAt: true,
  doneAt: true,
  refusedAt: true,
  cancelledAt: true,
  booking: { select: { guestName: true, guest: { select: { name: true } }, listing: { select: { address: true, city: true, place: { select: { name: true } } } } } },
} satisfies Prisma.ServiceRequestSelect;

type Row = Prisma.ServiceRequestGetPayload<{ select: typeof select }>;

export interface PartnerRequestView {
  id: string;
  reference: string;
  status: ServiceRequestStatus;
  serviceDate: string;
  startMinutes: number;
  persons: number;
  quantity: number;
  title: string;
  category: ServiceCategory;
  pricingModel: ServicePricingModel;
  /** The options' labels in the partner's language (French when not translated). */
  options: string[];
  guestFirstName: string | null;
  /** Only when an associé shared it for this request. */
  guestPhone: string | null;
  guestNote: string;
  meetingPoint: { address: string; placeName: string; city: string };
  /** What the partner is paid; null while the price is still to be set (quote). */
  partnerTotalCents: number | null;
  partnerPaidAt: string | null;
  refusalReason: string | null;
  sentAt: string | null;
  confirmedAt: string | null;
  doneAt: string | null;
  refusedAt: string | null;
  cancelledAt: string | null;
  can: { accept: boolean; refuse: boolean; complete: boolean };
  /** Accepting waits for the organization's price (a quote). */
  awaitingPrice: boolean;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || null;

function view(r: Row, locale: GuestLocale): PartnerRequestView {
  const assigned = r.status === "SENT_TO_PARTNER";
  return {
    id: r.id,
    reference: requestReference(r.id),
    status: r.status,
    serviceDate: iso(r.serviceDate),
    startMinutes: r.startMinutes,
    persons: r.persons,
    quantity: r.quantity,
    title: r.titleSnapshot,
    category: r.category,
    pricingModel: r.pricingModel,
    options: readServiceOptions(r.options).map((o) => pickLocalized(o.label, locale)?.text ?? ""),
    guestFirstName: firstName(r.booking.guest?.name ?? r.booking.guestName),
    guestPhone: r.guestPhoneShared ? r.contactPhone : null,
    guestNote: r.guestNote,
    meetingPoint: { address: r.booking.listing.address, placeName: r.booking.listing.place.name, city: r.booking.listing.city },
    partnerTotalCents: r.partnerTotalCents,
    partnerPaidAt: r.partnerPaidAt?.toISOString() ?? null,
    refusalReason: r.refusalReason,
    sentAt: r.sentAt?.toISOString() ?? null,
    confirmedAt: r.confirmedAt?.toISOString() ?? null,
    doneAt: r.doneAt?.toISOString() ?? null,
    refusedAt: r.refusedAt?.toISOString() ?? null,
    cancelledAt: r.cancelledAt?.toISOString() ?? null,
    can: { accept: assigned && r.partnerTotalCents !== null, refuse: assigned, complete: r.status === "CONFIRMED" },
    awaitingPrice: assigned && r.partnerTotalCents === null,
  };
}

export interface PartnerRequestLists {
  /** Assigned, waiting for the partner's answer. */
  toAnswer: PartnerRequestView[];
  /** Accepted, to carry out. */
  upcoming: PartnerRequestView[];
  /** Carried out, refused or cancelled: the latest first. */
  past: PartnerRequestView[];
  /** Σ of the partner's prices still to be paid (services carried out). */
  dueCents: number;
}

export const PARTNER_PAST_LIMIT = 50;

/** The partner's requests, by what is to be done. */
export async function partnerRequests(v: PartnerViewer, locale: GuestLocale = "fr"): Promise<PartnerRequestLists> {
  const [open, past, done] = await Promise.all([
    db.serviceRequest.findMany({ where: { ...where(v), status: { in: ["SENT_TO_PARTNER", "CONFIRMED"] } }, select, orderBy: [{ scheduledAt: "asc" }, { id: "asc" }], take: 300 }),
    db.serviceRequest.findMany({ where: { ...where(v), status: { in: ["DONE", "REFUSED", "CANCELLED"] } }, select, orderBy: [{ scheduledAt: "desc" }, { id: "asc" }], take: PARTNER_PAST_LIMIT }),
    statementRows(v),
  ]);
  const views = open.map((r) => view(r, locale));
  return {
    toAnswer: views.filter((r) => r.status === "SENT_TO_PARTNER"),
    upcoming: views.filter((r) => r.status === "CONFIRMED"),
    past: past.map((r) => view(r, locale)),
    dueCents: totalDue(done),
  };
}

/** One request of the partner, or null (unknown, not assigned, another partner's or organization's). */
export async function partnerRequest(v: PartnerViewer, id: string, locale: GuestLocale = "fr"): Promise<PartnerRequestView | null> {
  const r = await db.serviceRequest.findFirst({ where: { ...where(v), id }, select });
  return r && view(r, locale);
}

async function locked(tx: Prisma.TransactionClient, v: PartnerViewer, id: string) {
  const r = await lockRequestRow(tx, v, id);
  if (!r.sentAt) throw notFound();
  return r;
}

const who = (v: PartnerViewer) => ({ organizationId: v.organizationId, actorId: v.userId });

/** The partner accepts an assigned request: it is confirmed (needs its price: a quote waits for the organization). */
export async function acceptRequest(v: PartnerViewer, id: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const r = await locked(tx, v, id);
    if (r.status !== "SENT_TO_PARTNER") throw new AppError(409, "REQUEST_STATUS", "Cette demande n'attend plus de réponse.");
    if (r.partnerTotalCents === null || !checkMove(r, "CONFIRMED").ok) throw new AppError(409, "NO_PRICE", "Le prix de cette demande n'est pas encore fixé : l'équipe vous recontacte.");
    await applyStatusMove(tx, who(v), r, "CONFIRMED", { action: "service_request.partner_accepted", details: { from: r.status, to: "CONFIRMED", partnerId: v.partnerId, reference: requestReference(id) } });
  });
}

export const REFUSAL_REASON_MAX = 500;

/** The partner refuses an assigned request, with a reason (shown to the organization's associés). */
export async function refuseRequest(v: PartnerViewer, id: string, reason: string): Promise<void> {
  const text = reason.trim();
  if (!text || text.length > REFUSAL_REASON_MAX) throw new AppError(422, "REASON", "Indiquez la raison du refus (500 caractères au plus).");
  await db.$transaction(async (tx) => {
    const r = await locked(tx, v, id);
    if (r.status !== "SENT_TO_PARTNER") throw new AppError(409, "REQUEST_STATUS", "Cette demande n'attend plus de réponse.");
    await applyStatusMove(tx, who(v), r, "REFUSED", { action: "service_request.partner_refused", details: { from: r.status, to: "REFUSED", partnerId: v.partnerId, reference: requestReference(id), reasonLength: text.length } }, { refusalReason: text });
  });
}

/** The partner confirms that an accepted service was carried out: it is DONE, and posted to the journal. */
export async function completeRequest(v: PartnerViewer, id: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const r = await locked(tx, v, id);
    if (r.status !== "CONFIRMED" || !checkMove(r, "DONE").ok) throw new AppError(409, "REQUEST_STATUS", "Seule une demande acceptée peut être confirmée comme réalisée.");
    await applyStatusMove(tx, who(v), r, "DONE", { action: "service_request.partner_done", details: { from: r.status, to: "DONE", partnerId: v.partnerId, reference: requestReference(id) } });
  });
}

// ---------- Statements ----------

/**
 * The partner's services carried out (DONE, with their price), for the statements; `month` narrows to one month. The
 * conciergerie's requests and the jobs done at residents' (V2-6: resident_requests of the partner, DONE — the partner's
 * price is the job's cost; never the sale price or the margin).
 */
export async function statementRows(v: Pick<PartnerViewer, "organizationId" | "partnerId">, month?: string): Promise<PartnerStatementRow[]> {
  const window = month ? monthWindow(month) : null;
  const rows = await db.serviceRequest.findMany({
    where: {
      organizationId: v.organizationId,
      partnerId: v.partnerId,
      status: "DONE",
      partnerTotalCents: { not: null },
      ...(window && { serviceDate: { gte: new Date(`${window.from}T00:00:00Z`), lt: new Date(`${window.to}T00:00:00Z`) } }),
    },
    select: { id: true, serviceDate: true, startMinutes: true, titleSnapshot: true, persons: true, quantity: true, partnerTotalCents: true, partnerPaidAt: true },
    orderBy: [{ serviceDate: "asc" }, { startMinutes: "asc" }, { id: "asc" }],
    take: 5000,
  });
  const jobs = await db.residentRequest.findMany({
    where: {
      organizationId: v.organizationId,
      partnerId: v.partnerId,
      status: "DONE",
      costTotalCents: { not: null },
      serviceDate: window ? { gte: new Date(`${window.from}T00:00:00Z`), lt: new Date(`${window.to}T00:00:00Z`) } : { not: null },
    },
    select: { id: true, serviceDate: true, startMinutes: true, title: true, quantity: true, costTotalCents: true, partnerPaidAt: true },
    orderBy: [{ serviceDate: "asc" }, { startMinutes: "asc" }, { id: "asc" }],
    take: 5000,
  });
  return [
    ...rows.map((r) => ({
      id: r.id,
      reference: requestReference(r.id),
      serviceDate: iso(r.serviceDate),
      startMinutes: r.startMinutes,
      title: r.titleSnapshot,
      persons: r.persons,
      quantity: r.quantity,
      partnerTotalCents: r.partnerTotalCents!,
      partnerPaidAt: r.partnerPaidAt?.toISOString() ?? null,
      source: "CONCIERGE" as const,
    })),
    ...jobs.map((r) => ({
      id: r.id,
      reference: residentReference(r.id),
      serviceDate: iso(r.serviceDate!),
      startMinutes: r.startMinutes ?? 0,
      title: r.title,
      persons: 0,
      quantity: r.quantity,
      partnerTotalCents: r.costTotalCents!,
      partnerPaidAt: r.partnerPaidAt?.toISOString() ?? null,
      source: "RESIDENT" as const,
    })),
  ].sort((a, b) => a.serviceDate.localeCompare(b.serviceDate) || a.startMinutes - b.startMinutes || a.id.localeCompare(b.id));
}

/** Every month with services carried out (latest first), and the current month even when empty. */
export async function partnerMonths(v: Pick<PartnerViewer, "organizationId" | "partnerId">, now = new Date()): Promise<PartnerMonthSummary[]> {
  const months = summarizeByMonth(await statementRows(v));
  const current = localMonth(now);
  if (!months.some((m) => m.month === current)) months.unshift({ month: current, count: 0, totalCents: 0, paidCents: 0, dueCents: 0 });
  return months.sort((a, b) => b.month.localeCompare(a.month));
}

/** One month's statement (null for a malformed month). */
export async function partnerStatement(v: Pick<PartnerViewer, "organizationId" | "partnerId">, month: string): Promise<PartnerStatement | null> {
  if (!isMonth(month)) return null;
  return buildPartnerStatement(month, await statementRows(v, month));
}
