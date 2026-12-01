import "server-only";
import { renderResidentReportPdf, type ResidentReportInput } from "@/lib/resident/report-pdf";
import { slotText } from "@/lib/resident/slots";
import { residentReference } from "@/lib/resident/status";
import { fileStorage } from "@/lib/storage";
import { db } from "../db";
import { isoOf, lotText } from "./common";

/**
 * The report of a resident's service done (V2-6): the visit report of a remote-monitoring visit, the intervention
 * report of any other job — the task's check-list (ticked or not, with its photos) and the agent's remarks, or the
 * partner's note and photos. Built on request (never stored), for the resident's portal, the staff, and the e-mail.
 */

const KIND_LABEL = { MAINTENANCE: "Rapport d'intervention", GAS: "Bon de livraison", CLEANING: "Rapport de ménage", MONITORING: "Rapport de visite" } as const;
const MAX_PDF_PHOTOS = 12;

export async function reportInput(organizationId: string, requestId: string): Promise<ResidentReportInput | null> {
  const r = await db.residentRequest.findFirst({
    where: { id: requestId, organizationId, status: "DONE" },
    select: {
      id: true,
      kind: true,
      title: true,
      serviceDate: true,
      startMinutes: true,
      endMinutes: true,
      doneAt: true,
      workNote: true,
      saleTotalCents: true,
      copropriete: { select: { name: true, address: true, city: true } },
      lot: { select: { number: true, floor: true, building: { select: { name: true } } } },
      coproOwner: { select: { name: true } },
      partner: { select: { name: true } },
      organization: { select: { name: true, legalName: true, legalAddress: true, ice: true } },
      files: { where: { kind: "WORK_PHOTO" }, select: { fileKey: true, contentType: true }, orderBy: { createdAt: "asc" } },
      task: {
        select: {
          assignee: { select: { name: true } },
          items: { orderBy: { position: "asc" }, select: { label: true, checkedAt: true, _count: { select: { photos: true } } } },
          photos: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { storageKey: true } },
        },
      },
    },
  });
  if (!r) return null;
  const keys = [...(r.task?.photos.map((p) => ({ key: p.storageKey, type: "" })) ?? []), ...r.files.map((f) => ({ key: f.fileKey, type: f.contentType }))].slice(0, MAX_PDF_PHOTOS);
  const photos = [];
  for (const k of keys) {
    const f = await fileStorage().get(k.key).catch(() => null);
    if (f) photos.push({ bytes: f.bytes, contentType: k.type || f.contentType });
  }
  return {
    organization: { name: r.organization.name, legalName: r.organization.legalName, legalAddress: r.organization.legalAddress, ice: r.organization.ice },
    reference: residentReference(r.id),
    kindLabel: KIND_LABEL[r.kind],
    title: r.title,
    copropriete: r.copropriete,
    lot: lotText(r.lot),
    residentName: r.coproOwner.name,
    serviceDate: r.serviceDate ? isoOf(r.serviceDate) : null,
    window: r.startMinutes !== null && r.endMinutes !== null ? slotText({ start: r.startMinutes, end: r.endMinutes }) : null,
    doneAt: r.doneAt,
    doneBy: r.partner?.name ?? r.task?.assignee?.name ?? null,
    checklist: r.task?.items.map((i) => ({ label: i.label, checked: !!i.checkedAt, photos: i._count.photos })) ?? [],
    workNote: r.workNote,
    photos,
    amountCents: r.saleTotalCents,
  };
}

export async function reportPdf(organizationId: string, requestId: string, at = new Date()): Promise<Uint8Array | null> {
  const input = await reportInput(organizationId, requestId);
  return input && renderResidentReportPdf(input, at);
}

export const reportFileName = (requestId: string, kind: keyof typeof KIND_LABEL) => `${kind === "MONITORING" ? "rapport-de-visite" : "rapport"}-${residentReference(requestId)}.pdf`;
