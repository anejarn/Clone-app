import "server-only";
import { randomUUID } from "node:crypto";
import type { RevenueEventCategory } from "@/lib/generated/prisma/enums";
import { isoNight } from "@/lib/pricing";
import { boundsError, DAILY_CAP_BPS_MAX, DAILY_CAP_BPS_MIN, paramErrors, PROVISIONAL_EVENTS, type RevenueEventAdjustment, type RevenueParams } from "@/lib/revenue";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { recordNightPriceChanges } from "../channels/price-reminders";
import { db } from "../db";
import { AppError } from "../errors";
import { livePrices } from "./plan";

/**
 * Gestion des revenus (Lot 12): the organization's parameters, each home's floor / ceiling / mode / daily cap, and the
 * calendar of events. Every function takes the caller (an associé, checked by the server action) and only touches
 * its organization (« introuvable » otherwise); every change is audited.
 */

const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const NOT_FOUND = () => new AppError(404, "NOT_FOUND", "Logement introuvable.");

export async function saveRevenueParams(actor: Authorized, p: RevenueParams): Promise<void> {
  const errors = paramErrors(p);
  if (errors.length) throw new AppError(422, "INVALID", "Paramètres invalides : vérifiez les seuils (remplissage faible < élevé, réservation lointaine > dernière minute).");
  await db.$transaction(async (tx) => {
    await tx.revenueSettings.upsert({ where: { organizationId: actor.organizationId }, create: { organizationId: actor.organizationId, ...p }, update: p });
    await recordAudit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "revenue.settings_updated", targetType: "organization", targetId: actor.organizationId, details: { ...p } });
  });
}

export interface RevenueListingInput {
  floorCents: number;
  ceilingCents: number;
  mode: "SUGGEST" | "AUTO";
  maxDailyChangeBps: number;
}

/** Puts a home under revenue management, or changes its settings. */
export async function saveRevenueListing(actor: Authorized, listingId: string, input: RevenueListingInput): Promise<void> {
  const err = boundsError(input);
  if (err) throw new AppError(422, "INVALID_BOUNDS", err);
  if (!Number.isInteger(input.maxDailyChangeBps) || input.maxDailyChangeBps < DAILY_CAP_BPS_MIN || input.maxDailyChangeBps > DAILY_CAP_BPS_MAX) {
    throw new AppError(422, "INVALID_CAP", "La variation maximale par jour doit être comprise entre 1 et 100 %.");
  }
  if (input.mode !== "SUGGEST" && input.mode !== "AUTO") throw new AppError(422, "INVALID_MODE", "Mode inconnu.");
  await db.$transaction(async (tx) => {
    const listing = await tx.listing.findFirst({ where: { id: listingId, organizationId: actor.organizationId, category: "HOME" }, select: { id: true } });
    if (!listing) throw NOT_FOUND();
    const before = await tx.revenueListing.findUnique({ where: { listingId }, select: { floorCents: true, ceilingCents: true, mode: true, maxDailyChangeBps: true } });
    await tx.revenueListing.upsert({ where: { listingId }, create: { listingId, organizationId: actor.organizationId, ...input }, update: input });
    // Leaving the suggestions for the automatic mode: the worker decides from now on.
    if (input.mode === "AUTO") await tx.revenueSuggestion.deleteMany({ where: { organizationId: actor.organizationId, listingId, status: "PENDING" } });
    await recordAudit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "revenue.listing_updated", targetType: "listing", targetId: listingId, details: { before: before ?? null, after: { ...input } } });
  });
}

/**
 * Takes a home out of revenue management: its settings and suggestions to validate go, and so do the revenue prices
 * of its nights from today (journaled as UNDO, reported to the platforms): the home is back to Prix.
 */
export async function removeRevenueListing(actor: Authorized, listingId: string, today: string): Promise<{ nights: number }> {
  const organizationId = actor.organizationId;
  return db.$transaction(
    async (tx) => {
      const listing = await tx.listing.findFirst({ where: { id: listingId, organizationId, category: "HOME" }, select: { id: true, title: true, priceCents: true, cleaningFeeCents: true, minNights: true } });
      const managed = listing && (await tx.revenueListing.findUnique({ where: { listingId }, select: { organizationId: true } }));
      if (!listing || !managed || managed.organizationId !== organizationId) throw NOT_FOUND();
      const rows = await tx.revenueNightPrice.findMany({ where: { organizationId, listingId, night: { gte: asDate(today) } }, select: { night: true, priceCents: true, minNights: true } });
      const nights = rows.map((r) => isoNight(r.night));
      const live = await livePrices(tx, organizationId, listing, nights);
      await tx.revenueNightPrice.deleteMany({ where: { organizationId, listingId, night: { gte: asDate(today) } } });
      const after = await livePrices(tx, organizationId, listing, nights);
      const batchId = randomUUID();
      if (rows.length) {
        await tx.revenuePriceChange.createMany({
          data: rows.map((r) => {
            const n = isoNight(r.night);
            return { organizationId, listingId, night: r.night, beforeCents: r.priceCents, beforeMinNights: r.minNights, afterCents: null, afterMinNights: null, liveBeforeCents: live.get(n)!.cents, liveAfterCents: after.get(n)!.cents, origin: "UNDO" as const, batchId, actorId: actor.user.id };
          }),
        });
        await recordNightPriceChanges(
          tx,
          organizationId,
          listingId,
          listing.title,
          rows.map((r) => {
            const n = isoNight(r.night);
            return { night: n, beforeCents: live.get(n)!.cents, beforeMinNights: r.minNights, afterCents: after.get(n)!.cents, afterMinNights: null };
          }),
        );
      }
      await tx.revenueSuggestion.deleteMany({ where: { organizationId, listingId, status: "PENDING" } });
      await tx.revenueListing.delete({ where: { listingId } });
      await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "revenue.listing_removed", targetType: "listing", targetId: listingId, details: { nights: rows.length, batchId } });
      return { nights: rows.length };
    },
    { timeout: 60_000 },
  );
}

// ---------- Events ----------

export interface RevenueEventInputForm {
  name: string;
  category: RevenueEventCategory;
  startDate: string;
  endDate: string;
  adjustment: RevenueEventAdjustment;
  toVerify: boolean;
  notes: string;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function eventData(e: RevenueEventInputForm) {
  const name = e.name.trim();
  if (name.length < 2 || name.length > 120) throw new AppError(422, "INVALID_NAME", "Le nom doit faire entre 2 et 120 caractères.");
  if (!ISO.test(e.startDate) || !ISO.test(e.endDate) || Number.isNaN(Date.parse(e.startDate)) || Number.isNaN(Date.parse(e.endDate))) throw new AppError(422, "INVALID_DATES", "Dates invalides.");
  if (e.endDate < e.startDate) throw new AppError(422, "INVALID_DATES", "La dernière nuit doit être après la première.");
  if ((Date.parse(e.endDate) - Date.parse(e.startDate)) / 86_400_000 > 366) throw new AppError(422, "INVALID_DATES", "Un événement dure au plus un an.");
  const a = e.adjustment;
  if (a.type === "PERCENT" && (!Number.isInteger(a.bps) || a.bps < -9_000 || a.bps > 50_000)) throw new AppError(422, "INVALID_ADJUSTMENT", "Le pourcentage doit être compris entre −90 % et +500 %.");
  if (a.type === "FIXED" && (!Number.isInteger(a.cents) || Math.abs(a.cents) > 100_000_000)) throw new AppError(422, "INVALID_ADJUSTMENT", "Montant invalide.");
  return {
    name,
    category: e.category,
    startDate: asDate(e.startDate),
    endDate: asDate(e.endDate),
    adjustmentType: a.type,
    percentBps: a.type === "PERCENT" ? a.bps : null,
    amountCents: a.type === "FIXED" ? a.cents : null,
    toVerify: e.toVerify,
    notes: e.notes.trim().slice(0, 500),
  };
}

export async function listRevenueEvents(organizationId: string, opts: { from?: string } = {}) {
  return db.revenueEvent.findMany({ where: { organizationId, ...(opts.from && { endDate: { gte: asDate(opts.from) } }) }, orderBy: [{ startDate: "asc" }, { name: "asc" }, { id: "asc" }] });
}

export async function createRevenueEvent(actor: Authorized, e: RevenueEventInputForm): Promise<{ id: string }> {
  const data = eventData(e);
  return db.$transaction(async (tx) => {
    const row = await tx.revenueEvent.create({ data: { organizationId: actor.organizationId, ...data }, select: { id: true } });
    await recordAudit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "revenue_event.created", targetType: "revenue_event", targetId: row.id, details: { ...e, adjustment: { ...e.adjustment } } });
    return row;
  });
}

export async function updateRevenueEvent(actor: Authorized, id: string, e: RevenueEventInputForm): Promise<void> {
  const data = eventData(e);
  await db.$transaction(async (tx) => {
    const r = await tx.revenueEvent.updateMany({ where: { id, organizationId: actor.organizationId }, data });
    if (r.count !== 1) throw new AppError(404, "NOT_FOUND", "Événement introuvable.");
    await recordAudit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "revenue_event.updated", targetType: "revenue_event", targetId: id, details: { ...e, adjustment: { ...e.adjustment } } });
  });
}

export async function deleteRevenueEvent(actor: Authorized, id: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const ev = await tx.revenueEvent.findFirst({ where: { id, organizationId: actor.organizationId }, select: { name: true } });
    if (!ev) throw new AppError(404, "NOT_FOUND", "Événement introuvable.");
    await tx.revenueEvent.delete({ where: { id } });
    await recordAudit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "revenue_event.deleted", targetType: "revenue_event", targetId: id, details: { name: ev.name } });
  });
}

/** Copies the provisional calendar (lib/revenue/events-seed.ts) into the organization, skipping the events already there. */
export async function addProvisionalEvents(organizationId: string, actorId: string | null): Promise<{ added: number }> {
  return db.$transaction(async (tx) => {
    const existing = await tx.revenueEvent.findMany({ where: { organizationId }, select: { name: true, startDate: true } });
    const key = (name: string, start: string) => `${name}|${start}`;
    const have = new Set(existing.map((e) => key(e.name, isoNight(e.startDate))));
    const todo = PROVISIONAL_EVENTS.filter((e) => !have.has(key(e.name, e.startDate)));
    if (todo.length) await tx.revenueEvent.createMany({ data: todo.map((e) => ({ organizationId, ...eventData(e) })) });
    await recordAudit(tx, { organizationId, actorId, action: "revenue_event.provisional_added", targetType: "organization", targetId: organizationId, details: { added: todo.length } });
    return { added: todo.length };
  });
}
