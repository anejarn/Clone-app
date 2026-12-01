import "server-only";
import { syncResidentFinance } from "@/lib/finance/post";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { ResidentRequestStatus, ResidentServiceKind } from "@/lib/generated/prisma/enums";
import { slotText } from "@/lib/resident/slots";
import { residentReference } from "@/lib/resident/status";
import { fileStorage } from "@/lib/storage";
import type { PartnerViewer } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { notifyApprovalRequested, settleOnStatement, type ApprovalNotice } from "./billing";
import { isoOf, placeOf, placeSelect, residentAudit, text } from "./common";
import { dropResidentFiles, storePhotos } from "./files";
import { notifyResident } from "./notify";

/**
 * Residents' jobs in the partner portal (V2-6, /partenaire/interventions): the maintenance jobs an associé gave to the
 * partner (resident_requests.partnerId = the partner, scheduled or later). Confined to the organization (row-level
 * security and every where) and to the partner; another partner's job, or one taken back, is « introuvable ».
 *
 * What the partner sees: the job, when, where (the residence's address, building, lot, floor), the resident's first
 * name, the description and the resident's photos, the devis lines' labels and quantities, and their own price (the
 * cost of the devis). Never the sale price, the margin, the resident's e-mail or phone, another partner's jobs.
 */

const VISIBLE: ResidentRequestStatus[] = ["SCHEDULED", "DONE", "CANCELLED"];
const notFound = () => new AppError(404, "NOT_FOUND", "Intervention introuvable.");

const select = {
  id: true,
  kind: true,
  status: true,
  title: true,
  description: true,
  serviceDate: true,
  startMinutes: true,
  endMinutes: true,
  costTotalCents: true,
  workNote: true,
  doneAt: true,
  cancelledAt: true,
  ...placeSelect,
  quotes: { where: { status: "ACCEPTED" }, select: { lines: true }, take: 1 },
  files: { orderBy: { createdAt: "asc" }, select: { id: true, kind: true } },
} satisfies Prisma.ResidentRequestSelect;

export interface PartnerJobView {
  id: string;
  reference: string;
  kind: ResidentServiceKind;
  status: ResidentRequestStatus;
  title: string;
  description: string;
  serviceDate: string | null;
  window: string | null;
  address: { residence: string; street: string; city: string; lot: string };
  residentFirstName: string | null;
  /** Labels and quantities of the accepted devis (no amounts). */
  items: { label: string; quantity: number }[];
  /** What the partner is paid (the devis' cost). */
  partnerTotalCents: number | null;
  workNote: string;
  doneAt: string | null;
  requestPhotos: string[];
  workPhotos: string[];
  canComplete: boolean;
}

function view(r: Prisma.ResidentRequestGetPayload<{ select: typeof select }>): PartnerJobView {
  // Only the place and the first name: never the resident's or owner's e-mail or phone.
  const place = placeOf(r);
  const lines = Array.isArray(r.quotes[0]?.lines) ? (r.quotes[0].lines as { label?: unknown; quantity?: unknown }[]) : [];
  return {
    id: r.id,
    reference: residentReference(r.id),
    kind: r.kind,
    status: r.status,
    title: r.title,
    description: r.description,
    serviceDate: r.serviceDate ? isoOf(r.serviceDate) : null,
    window: r.startMinutes !== null && r.endMinutes !== null ? slotText({ start: r.startMinutes, end: r.endMinutes }) : null,
    address: { residence: place.residence, street: place.street, city: place.city, lot: place.kind === "LOT" ? place.lot : "" },
    residentFirstName: place.personName.trim().split(/\s+/)[0] || null,
    items: lines.flatMap((l) => (typeof l.label === "string" && typeof l.quantity === "number" ? [{ label: l.label, quantity: l.quantity }] : [])),
    partnerTotalCents: r.costTotalCents,
    workNote: r.workNote,
    doneAt: r.doneAt?.toISOString() ?? null,
    requestPhotos: r.files.filter((f) => f.kind === "REQUEST_PHOTO").map((f) => f.id),
    workPhotos: r.files.filter((f) => f.kind === "WORK_PHOTO").map((f) => f.id),
    canComplete: r.status === "SCHEDULED",
  };
}

const where = (v: PartnerViewer): Prisma.ResidentRequestWhereInput => ({ organizationId: v.organizationId, partnerId: v.partnerId, status: { in: VISIBLE } });

export async function partnerJobs(v: PartnerViewer): Promise<{ upcoming: PartnerJobView[]; past: PartnerJobView[] }> {
  const [upcoming, past] = await Promise.all([
    db.residentRequest.findMany({ where: { ...where(v), status: "SCHEDULED" }, select, orderBy: [{ serviceDate: "asc" }, { startMinutes: "asc" }, { id: "asc" }], take: 200 }),
    db.residentRequest.findMany({ where: { ...where(v), status: { in: ["DONE", "CANCELLED"] } }, select, orderBy: [{ serviceDate: "desc" }, { id: "asc" }], take: 50 }),
  ]);
  return { upcoming: upcoming.map(view), past: past.map(view) };
}

export async function partnerJob(v: PartnerViewer, id: string): Promise<PartnerJobView | null> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
  const r = await db.residentRequest.findFirst({ where: { ...where(v), id }, select });
  return r && view(r);
}

/** A photo of a job given to the partner (the resident's or the partner's own), else null. */
export async function partnerJobPhoto(v: PartnerViewer, id: string, photoId: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(photoId) || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
  const f = await db.residentFile.findFirst({ where: { id: photoId, organizationId: v.organizationId, request: { id, partnerId: v.partnerId, status: { in: VISIBLE } } }, select: { fileKey: true } });
  if (!f) return null;
  const file = await fileStorage().get(f.fileKey);
  return file && { bytes: file.bytes, contentType: file.contentType };
}

/** The partner confirms the job done, with at least one photo and their remarks: DONE, posted to the journal. */
export async function completeJob(v: PartnerViewer, id: string, note: string, photos: Uint8Array[], now = new Date()): Promise<void> {
  const workNote = text(note, 0, 4000, "Observations : 4000 caractères au maximum.");
  if (photos.length === 0) throw new AppError(422, "PHOTO_REQUIRED", "Ajoutez au moins une photo de l'intervention.");
  const job = await partnerJob(v, id);
  if (!job) throw notFound();
  const files = await storePhotos(v.organizationId, id, photos, "WORK_PHOTO", v.userId);
  let notice: ApprovalNotice | null = null;
  try {
    await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string; status: string; partnerId: string | null }[]>`
        SELECT "id", "status"::text AS "status", "partnerId" FROM "resident_requests" WHERE "id" = ${id} AND "organizationId" = ${v.organizationId} FOR UPDATE`;
      const r = rows[0];
      if (!r || r.partnerId !== v.partnerId) throw notFound();
      if (r.status !== "SCHEDULED") throw new AppError(409, "REQUEST_STATE", "Cette intervention n'est plus à faire.");
      await tx.residentFile.createMany({ data: files });
      await tx.residentRequest.update({ where: { id: r.id }, data: { status: "DONE", doneAt: now, ...(workNote && { workNote }) } });
      await syncResidentFinance(tx, r.id, v.userId);
      notice = await settleOnStatement(tx, v.organizationId, v.userId, r.id);
      await residentAudit(tx, v.organizationId, v.userId, "resident.partner_done", "resident_request", r.id, { partnerId: v.partnerId, photos: files.length });
    });
  } catch (e) {
    await dropResidentFiles(files.map((f) => f.fileKey));
    throw e;
  }
  await notifyApprovalRequested(v.organizationId, notice);
  await notifyResident(v.organizationId, id, "done");
}
