import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { ResidentQuoteStatus, ResidentRequestStatus, ResidentServiceKind, ServicePaymentMethod } from "@/lib/generated/prisma/enums";
import { marginBps } from "@/lib/concierge/pricing";
import { readQuoteLines, quoteValid, type QuoteLine } from "@/lib/resident/quote";
import { residentMayCancel, slotText } from "@/lib/resident/slots";
import { OPEN_STATUSES, residentCanCancel, residentReference } from "@/lib/resident/status";
import { fileStorage } from "@/lib/storage";
import { db } from "../db";
import { membership, type CoownerViewer } from "../syndic/coowner";
import { isoOf, lotText, residentSettings, todayIso } from "./common";

/**
 * What each side sees of the residents' requests (V2-6). Explicit selects:
 * - the resident: their own requests only (coproOwnerId = their copropriétaire row of the copropriété), the price they
 *   pay, the devis (lines and totals, never the cost or the margin), photos, the report once done;
 * - the associés: everything, including cost and margin, the task and its agent, the partner, the journal;
 * - the partner (lib/server/resident/partner.ts): the jobs given to them, their price (the cost), never the sale
 *   price, the margin or the resident's contact.
 */

const window = (start: number | null, end: number | null) => (start !== null && end !== null ? slotText({ start, end }) : null);

// ---------- Resident ----------

export interface ResidentRequestRow {
  id: string;
  reference: string;
  kind: ResidentServiceKind;
  status: ResidentRequestStatus;
  title: string;
  lot: string;
  serviceDate: string | null;
  window: string | null;
  saleTotalCents: number | null;
  createdAt: string;
}

const rowSelect = {
  id: true,
  kind: true,
  status: true,
  title: true,
  serviceDate: true,
  startMinutes: true,
  endMinutes: true,
  saleTotalCents: true,
  createdAt: true,
  lot: { select: { number: true, floor: true, building: { select: { name: true } } } },
} satisfies Prisma.ResidentRequestSelect;

const toRow = (r: Prisma.ResidentRequestGetPayload<{ select: typeof rowSelect }>): ResidentRequestRow => ({
  id: r.id,
  reference: residentReference(r.id),
  kind: r.kind,
  status: r.status,
  title: r.title,
  lot: lotText(r.lot),
  serviceDate: r.serviceDate ? isoOf(r.serviceDate) : null,
  window: window(r.startMinutes, r.endMinutes),
  saleTotalCents: r.saleTotalCents,
  createdAt: r.createdAt.toISOString(),
});

/** The resident's requests in a copropriété (open first, then the latest), monitoring visits included. */
export async function myRequests(viewer: CoownerViewer, coproprieteId: string): Promise<ResidentRequestRow[]> {
  const m = await membership(viewer, coproprieteId);
  const rows = await db.residentRequest.findMany({ where: { organizationId: viewer.organizationId, coproprieteId, coproOwnerId: m.ownerId }, select: rowSelect, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 200 });
  const open = new Set<string>(OPEN_STATUSES);
  return rows.map(toRow).sort((a, b) => Number(open.has(b.status)) - Number(open.has(a.status)));
}

export interface QuoteView {
  id: string;
  number: number;
  status: ResidentQuoteStatus;
  lines: Pick<QuoteLine, "label" | "quantity" | "unitCents" | "totalCents">[];
  totalCents: number;
  validUntil: string;
  note: string;
  createdAt: string;
  /** The one waiting for the resident and still valid. */
  answerable: boolean;
  expired: boolean;
}

export interface ResidentRequestDetail extends ResidentRequestRow {
  description: string;
  workNote: string;
  doneAt: string | null;
  paidAt: string | null;
  cancelReason: string | null;
  quotes: QuoteView[];
  requestPhotos: string[];
  /** Ids of the job's photos (the task's and the partner's), served by the portal's route. */
  workPhotos: string[];
  checklist: { label: string; checked: boolean }[];
  canCancel: boolean;
  /** Online cancellation is over (the notice), though the status would allow it. */
  tooLateToCancel: boolean;
  planId: string | null;
}

/** One of the resident's requests, or null (another resident's, another copropriété's, unknown). */
export async function myRequest(viewer: CoownerViewer, coproprieteId: string, id: string, now = new Date()): Promise<ResidentRequestDetail | null> {
  const m = await membership(viewer, coproprieteId);
  const r = await db.residentRequest.findFirst({
    where: { id, organizationId: viewer.organizationId, coproprieteId, coproOwnerId: m.ownerId },
    select: {
      ...rowSelect,
      description: true,
      workNote: true,
      doneAt: true,
      paidAt: true,
      cancelReason: true,
      planId: true,
      quotes: { orderBy: { number: "desc" }, select: { id: true, number: true, status: true, lines: true, totalCents: true, validUntil: true, note: true, createdAt: true } },
      files: { orderBy: { createdAt: "asc" }, select: { id: true, kind: true } },
      task: { select: { items: { orderBy: { position: "asc" }, select: { label: true, checkedAt: true } }, photos: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true } } } },
    },
  });
  if (!r) return null;
  const today = todayIso(now.getTime());
  const settings = await residentSettings(viewer.organizationId);
  const statusAllows = residentCanCancel(r.status) && r.kind !== "MONITORING";
  const noticeOk = r.status !== "SCHEDULED" || residentMayCancel(r.serviceDate ? isoOf(r.serviceDate) : null, r.startMinutes, settings.cancelNoticeHours, now);
  return {
    ...toRow(r),
    description: r.description,
    workNote: r.status === "DONE" ? r.workNote : "",
    doneAt: r.doneAt?.toISOString() ?? null,
    paidAt: r.paidAt?.toISOString() ?? null,
    cancelReason: r.cancelReason,
    planId: r.planId,
    quotes: r.quotes.map((q) => {
      const valid = quoteValid(isoOf(q.validUntil), today);
      return {
        id: q.id,
        number: q.number,
        status: q.status,
        // Never the cost of a line.
        lines: readQuoteLines(q.lines).map((l) => ({ label: l.label, quantity: l.quantity, unitCents: l.unitCents, totalCents: l.totalCents })),
        totalCents: q.totalCents,
        validUntil: isoOf(q.validUntil),
        note: q.note,
        createdAt: q.createdAt.toISOString(),
        answerable: q.status === "SENT" && r.status === "QUOTED" && valid,
        expired: q.status === "SENT" && !valid,
      };
    }),
    requestPhotos: r.files.filter((f) => f.kind === "REQUEST_PHOTO").map((f) => f.id),
    workPhotos: r.status === "DONE" ? [...(r.task?.photos.map((p) => `t-${p.id}`) ?? []), ...r.files.filter((f) => f.kind === "WORK_PHOTO").map((f) => f.id)] : [],
    checklist: r.status === "DONE" ? (r.task?.items.map((i) => ({ label: i.label, checked: !!i.checkedAt })) ?? []) : [],
    canCancel: statusAllows && noticeOk && !r.paidAt,
    tooLateToCancel: statusAllows && !noticeOk && !r.paidAt,
  };
}

/**
 * A photo of one of the resident's requests: theirs (REQUEST_PHOTO), or once done the job's (task photo « t-<id> » or
 * WORK_PHOTO). Null otherwise.
 */
export async function myRequestPhoto(viewer: CoownerViewer, coproprieteId: string, requestId: string, photoId: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  if (!/^(t-)?[A-Za-z0-9_-]{1,64}$/.test(photoId)) return null;
  const m = await membership(viewer, coproprieteId);
  const r = await db.residentRequest.findFirst({ where: { id: requestId, organizationId: viewer.organizationId, coproprieteId, coproOwnerId: m.ownerId }, select: { id: true, status: true } });
  if (!r) return null;
  let key: string | null = null;
  if (photoId.startsWith("t-")) {
    if (r.status !== "DONE") return null;
    const p = await db.taskPhoto.findFirst({ where: { id: photoId.slice(2), organizationId: viewer.organizationId, task: { residentRequestId: r.id } }, select: { storageKey: true } });
    key = p?.storageKey ?? null;
  } else {
    const f = await db.residentFile.findFirst({ where: { id: photoId, requestId: r.id, organizationId: viewer.organizationId }, select: { fileKey: true, kind: true } });
    if (f && (f.kind === "REQUEST_PHOTO" || r.status === "DONE")) key = f.fileKey;
  }
  if (!key) return null;
  const file = await fileStorage().get(key);
  return file && { bytes: file.bytes, contentType: file.contentType };
}

/** Whether the resident may download the request's report (theirs, done). */
export async function myReportAllowed(viewer: CoownerViewer, coproprieteId: string, requestId: string): Promise<{ kind: ResidentServiceKind } | null> {
  const m = await membership(viewer, coproprieteId);
  return db.residentRequest.findFirst({ where: { id: requestId, organizationId: viewer.organizationId, coproprieteId, coproOwnerId: m.ownerId, status: "DONE" }, select: { kind: true } });
}

// ---------- Staff ----------

export interface StaffFilters {
  status?: ResidentRequestStatus | "OPEN";
  kind?: ResidentServiceKind;
  coproprieteId?: string;
}

export interface StaffRequestRow extends ResidentRequestRow {
  copropriete: string;
  coproprieteId: string;
  resident: string;
  costTotalCents: number | null;
  marginCents: number | null;
  assignee: string | null;
  partner: string | null;
  paid: boolean;
}

export const STAFF_LIST_LIMIT = 300;

export async function staffRequests(organizationId: string, f: StaffFilters = {}): Promise<{ items: StaffRequestRow[]; truncated: boolean }> {
  const rows = await db.residentRequest.findMany({
    where: {
      organizationId,
      ...(f.status === "OPEN" ? { status: { in: [...OPEN_STATUSES] } } : f.status ? { status: f.status } : {}),
      ...(f.kind && { kind: f.kind }),
      ...(f.coproprieteId && { coproprieteId: f.coproprieteId }),
    },
    select: { ...rowSelect, coproprieteId: true, costTotalCents: true, marginCents: true, paidAt: true, copropriete: { select: { name: true } }, coproOwner: { select: { name: true } }, partner: { select: { name: true } }, task: { select: { assignee: { select: { name: true } } } } },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: STAFF_LIST_LIMIT + 1,
  });
  return {
    items: rows.slice(0, STAFF_LIST_LIMIT).map((r) => ({
      ...toRow(r),
      copropriete: r.copropriete.name,
      coproprieteId: r.coproprieteId,
      resident: r.coproOwner.name,
      costTotalCents: r.costTotalCents,
      marginCents: r.marginCents,
      assignee: r.task?.assignee?.name ?? null,
      partner: r.partner?.name ?? null,
      paid: !!r.paidAt,
    })),
    truncated: rows.length > STAFF_LIST_LIMIT,
  };
}

export interface StaffRequestDetail extends StaffRequestRow {
  description: string;
  workNote: string;
  internalNote: string;
  quantity: number;
  unitPriceCents: number | null;
  marginBps: number | null;
  residentEmail: string | null;
  residentPhone: string | null;
  address: string;
  doneAt: string | null;
  paidAt: string | null;
  paymentMethod: ServicePaymentMethod | null;
  cancelReason: string | null;
  partnerId: string | null;
  planId: string | null;
  reportSentAt: string | null;
  quotes: (Omit<QuoteView, "lines"> & { lines: QuoteLine[]; costTotalCents: number; marginCents: number })[];
  task: { id: string; status: string; assigneeId: string | null } | null;
  files: { id: string; kind: string; url: string }[];
  journal: { account: string; amountCents: number; period: string }[];
}

export async function staffRequest(organizationId: string, id: string, now = new Date()): Promise<StaffRequestDetail | null> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
  const r = await db.residentRequest.findFirst({
    where: { id, organizationId },
    select: {
      ...rowSelect,
      coproprieteId: true,
      costTotalCents: true,
      marginCents: true,
      paidAt: true,
      paymentMethod: true,
      description: true,
      workNote: true,
      internalNote: true,
      quantity: true,
      unitPriceCents: true,
      doneAt: true,
      cancelReason: true,
      partnerId: true,
      planId: true,
      reportSentAt: true,
      copropriete: { select: { name: true, address: true, city: true } },
      coproOwner: { select: { name: true, email: true, phone: true } },
      partner: { select: { name: true } },
      task: { select: { id: true, status: true, assigneeId: true, assignee: { select: { name: true } } } },
      quotes: { orderBy: { number: "desc" } },
      files: { orderBy: { createdAt: "asc" }, select: { id: true, kind: true, fileKey: true } },
    },
  });
  if (!r) return null;
  const today = todayIso(now.getTime());
  const journal = await db.financialEntry.findMany({ where: { organizationId, residentRequestId: r.id }, select: { account: true, amountCents: true, period: true }, orderBy: { seq: "asc" } });
  return {
    ...toRow(r),
    copropriete: r.copropriete.name,
    coproprieteId: r.coproprieteId,
    resident: r.coproOwner.name,
    costTotalCents: r.costTotalCents,
    marginCents: r.marginCents,
    marginBps: r.saleTotalCents !== null && r.marginCents !== null ? marginBps(r.saleTotalCents, r.marginCents) : null,
    assignee: r.task?.assignee?.name ?? null,
    partner: r.partner?.name ?? null,
    paid: !!r.paidAt,
    description: r.description,
    workNote: r.workNote,
    internalNote: r.internalNote,
    quantity: r.quantity,
    unitPriceCents: r.unitPriceCents,
    residentEmail: r.coproOwner.email,
    residentPhone: r.coproOwner.phone,
    address: [r.copropriete.address, r.copropriete.city].filter(Boolean).join(", "),
    doneAt: r.doneAt?.toISOString() ?? null,
    paidAt: r.paidAt?.toISOString() ?? null,
    paymentMethod: r.paymentMethod,
    cancelReason: r.cancelReason,
    partnerId: r.partnerId,
    planId: r.planId,
    reportSentAt: r.reportSentAt?.toISOString() ?? null,
    quotes: r.quotes.map((q) => {
      const valid = quoteValid(isoOf(q.validUntil), today);
      return { id: q.id, number: q.number, status: q.status, lines: readQuoteLines(q.lines), totalCents: q.totalCents, costTotalCents: q.costTotalCents, marginCents: q.marginCents, validUntil: isoOf(q.validUntil), note: q.note, createdAt: q.createdAt.toISOString(), answerable: false, expired: q.status === "SENT" && !valid };
    }),
    task: r.task && { id: r.task.id, status: r.task.status, assigneeId: r.task.assigneeId },
    files: r.files.map((f) => ({ id: f.id, kind: f.kind, url: fileStorage().url(f.fileKey) })),
    journal,
  };
}

/** Counts for the staff list's header: open requests by status. */
export async function staffCounts(organizationId: string) {
  const g = await db.residentRequest.groupBy({ by: ["status"], where: { organizationId, status: { in: [...OPEN_STATUSES] } }, _count: true });
  return Object.fromEntries(g.map((x) => [x.status, x._count])) as Partial<Record<ResidentRequestStatus, number>>;
}
