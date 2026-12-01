import "server-only";
import { renderResidentReportPdf, type ResidentReportInput } from "@/lib/resident/report-pdf";
import { slotText } from "@/lib/resident/slots";
import { residentReference } from "@/lib/resident/status";
import { fileStorage } from "@/lib/storage";
import { db } from "../db";
import { docLocale, pdfMessages, type DocLocale } from "@/lib/i18n/documents";
import { isoOf, placeOf, placeSelect } from "./common";

/**
 * The report of a resident's service done (V2-6): the visit report of a remote-monitoring visit, the intervention
 * report of any other job — the task's check-list (ticked or not, with its photos) and the agent's remarks, or the
 * partner's note and photos. Built on request (never stored), for the resident's portal, the staff, and the e-mail.
 */

const MAX_PDF_PHOTOS = 12;

/** `locale`: the language of the report (default: the request's — the resident's portal language when they asked). */
export async function reportInput(organizationId: string, requestId: string, locale?: DocLocale): Promise<(ResidentReportInput & { locale: DocLocale }) | null> {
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
      locale: true,
      ...placeSelect,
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
  const place = placeOf(r);
  const lang = locale ?? docLocale(r.locale);
  const p = pdfMessages(lang);
  return {
    locale: lang,
    organization: { name: r.organization.name, legalName: r.organization.legalName, legalAddress: r.organization.legalAddress, ice: r.organization.ice },
    reference: residentReference(r.id),
    kindLabel: p.report.kind[r.kind],
    title: r.title,
    copropriete: { name: place.residence, address: place.street, city: place.city },
    // The lot in the report's language; a managed home is named by its title (already the residence line).
    lot: place.kind === "LOT" && r.lot ? [p.lot.replace("{number}", r.lot.number), r.lot.building?.name, r.lot.floor != null ? p.floor.replace("{floor}", String(r.lot.floor)) : null].filter(Boolean).join(" · ") : "",
    residentName: place.personName,
    owner: place.kind === "HOME",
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

export async function reportPdf(organizationId: string, requestId: string, at = new Date(), locale?: DocLocale): Promise<Uint8Array | null> {
  const input = await reportInput(organizationId, requestId, locale);
  return input && renderResidentReportPdf(input, at, input.locale);
}

export const reportFileName = (requestId: string, kind: "MAINTENANCE" | "GAS" | "CLEANING" | "MONITORING") => `${kind === "MONITORING" ? "rapport-de-visite" : "rapport"}-${residentReference(requestId)}.pdf`;
