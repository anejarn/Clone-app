import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { ResidentServiceKind } from "@/lib/generated/prisma/enums";
import { DEFAULT_RESIDENT_CHECKLISTS, pickText, readChecklist, readLocalized, RESIDENT_KINDS, type ChecklistItem, type Localized } from "@/lib/resident/offers";
import { readSlots, type Slot } from "@/lib/resident/slots";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { residentAudit, residentSettings, type ResidentSettings } from "./common";

/**
 * The organization's catalogue of residents' services (V2-6) and its parameters — prices, durations, visits per month,
 * check-lists, slots, notice and cancellation delays, devis validity. Nothing is hard-coded: every organization types
 * its own (the seed's demo values say « démo »). Associés only (the actions check the section first).
 */

export interface OfferInput {
  kind: ResidentServiceKind;
  label: Localized;
  description: Localized | null;
  /** Null exactly for MAINTENANCE (on devis). */
  priceCents: number | null;
  costCents: number;
  durationMinutes: number | null;
  visitsPerMonth: number | null;
  checklist: ChecklistItem[];
  active: boolean;
  position: number;
}

function checkOffer(i: OfferInput) {
  if (!(RESIDENT_KINDS as readonly string[]).includes(i.kind)) throw new AppError(422, "INVALID_FIELD", "Type de service invalide.");
  if (!i.label.fr.trim() || i.label.fr.length > 160) throw new AppError(422, "INVALID_FIELD", "Nom en français : 1 à 160 caractères.");
  if ((i.kind === "MAINTENANCE") !== (i.priceCents === null)) throw new AppError(422, "INVALID_PRICE", i.kind === "MAINTENANCE" ? "La maintenance est sur devis : pas de prix au catalogue." : "Indiquez le prix.");
  if (i.priceCents !== null && i.costCents > i.priceCents) throw new AppError(422, "INVALID_PRICE", "Le coût dépasse le prix : marge négative.");
  if ((i.kind === "CLEANING") !== (i.durationMinutes !== null) || (i.durationMinutes !== null && (i.durationMinutes < 30 || i.durationMinutes > 720))) throw new AppError(422, "INVALID_FIELD", "Durée d'un ménage : 30 à 720 minutes.");
  if ((i.kind === "MONITORING") !== (i.visitsPerMonth !== null) || (i.visitsPerMonth !== null && (i.visitsPerMonth < 1 || i.visitsPerMonth > 8))) throw new AppError(422, "INVALID_FIELD", "Visites par mois : 1 à 8.");
}

function data(i: OfferInput) {
  return {
    kind: i.kind,
    label: i.label as Prisma.InputJsonObject,
    description: (i.description ?? { fr: "" }) as Prisma.InputJsonObject,
    priceCents: i.priceCents,
    costCents: i.costCents,
    durationMinutes: i.durationMinutes,
    visitsPerMonth: i.visitsPerMonth,
    checklist: (i.checklist.length ? i.checklist : DEFAULT_RESIDENT_CHECKLISTS[i.kind]) as unknown as Prisma.InputJsonArray,
    active: i.active,
    position: i.position,
  };
}

/** Creates (id null) or changes an offer; its kind never changes. */
export async function saveOffer(actor: Authorized, id: string | null, input: OfferInput): Promise<{ id: string }> {
  checkOffer(input);
  return db.$transaction(async (tx) => {
    let offer: { id: string };
    if (id) {
      const current = await tx.residentOffer.findFirst({ where: { id, organizationId: actor.organizationId }, select: { id: true, kind: true } });
      if (!current) throw new AppError(404, "NOT_FOUND", "Service introuvable.");
      if (current.kind !== input.kind) throw new AppError(422, "INVALID_FIELD", "Le type d'un service ne change pas : créez-en un autre.");
      offer = await tx.residentOffer.update({ where: { id: current.id }, data: data(input), select: { id: true } });
    } else {
      offer = await tx.residentOffer.create({ data: { organizationId: actor.organizationId, ...data(input) }, select: { id: true } });
    }
    await residentAudit(tx, actor.organizationId, actor.user.id, "resident.offer_saved", "resident_offer", offer.id, { kind: input.kind, created: !id, priceCents: input.priceCents, active: input.active });
    return offer;
  });
}

export interface OfferRow {
  id: string;
  kind: ResidentServiceKind;
  label: Localized;
  description: Localized;
  priceCents: number | null;
  costCents: number;
  durationMinutes: number | null;
  visitsPerMonth: number | null;
  checklist: ChecklistItem[];
  active: boolean;
  position: number;
}

const toRow = (o: Prisma.ResidentOfferGetPayload<object>): OfferRow => ({
  id: o.id,
  kind: o.kind,
  label: readLocalized(o.label),
  description: readLocalized(o.description),
  priceCents: o.priceCents,
  costCents: o.costCents,
  durationMinutes: o.durationMinutes,
  visitsPerMonth: o.visitsPerMonth,
  checklist: readChecklist(o.checklist),
  active: o.active,
  position: o.position,
});

/** The catalogue for the team (with costs), by kind then position. */
export async function staffOffers(organizationId: string): Promise<OfferRow[]> {
  const rows = await db.residentOffer.findMany({ where: { organizationId }, orderBy: [{ kind: "asc" }, { position: "asc" }, { createdAt: "asc" }] });
  return rows.map(toRow);
}

export async function staffOffer(organizationId: string, id: string): Promise<OfferRow | null> {
  const o = await db.residentOffer.findFirst({ where: { id, organizationId } });
  return o && toRow(o);
}

/** What a resident sees of the catalogue: active offers, in their language, prices only (never the cost). */
export interface ResidentOfferView {
  id: string;
  kind: ResidentServiceKind;
  label: string;
  description: string;
  priceCents: number | null;
  durationMinutes: number | null;
  visitsPerMonth: number | null;
}

export async function residentOffers(organizationId: string, locale: string): Promise<ResidentOfferView[]> {
  const rows = await db.residentOffer.findMany({
    where: { organizationId, active: true },
    select: { id: true, kind: true, label: true, description: true, priceCents: true, durationMinutes: true, visitsPerMonth: true },
    orderBy: [{ kind: "asc" }, { position: "asc" }, { createdAt: "asc" }],
  });
  return rows.map((o) => ({ id: o.id, kind: o.kind, label: pickText(o.label, locale), description: pickText(o.description, locale), priceCents: o.priceCents, durationMinutes: o.durationMinutes, visitsPerMonth: o.visitsPerMonth }));
}

export { residentSettings };
export type { ResidentSettings };

export interface SettingsInput {
  leadHours: number;
  cancelNoticeHours: number;
  quoteValidityDays: number;
  slots: Slot[];
}

export async function updateResidentSettings(actor: Authorized, input: SettingsInput): Promise<void> {
  const int = (n: number, min: number, max: number) => Number.isSafeInteger(n) && n >= min && n <= max;
  if (!int(input.leadHours, 0, 720) || !int(input.cancelNoticeHours, 0, 720)) throw new AppError(422, "INVALID_FIELD", "Délais : 0 à 720 heures.");
  if (!int(input.quoteValidityDays, 1, 90)) throw new AppError(422, "INVALID_FIELD", "Validité d'un devis : 1 à 90 jours.");
  if (!readSlots(input.slots)) throw new AppError(422, "INVALID_FIELD", "Créneaux invalides.");
  await db.$transaction(async (tx) => {
    await tx.organization.update({
      where: { id: actor.organizationId },
      data: { residentLeadHours: input.leadHours, residentCancelNoticeHours: input.cancelNoticeHours, residentQuoteValidityDays: input.quoteValidityDays, residentSlots: input.slots as unknown as Prisma.InputJsonArray },
    });
    await residentAudit(tx, actor.organizationId, actor.user.id, "resident.settings_updated", "organization", actor.organizationId, { ...input, slots: input.slots.length });
  });
}
