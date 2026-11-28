import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/lib/generated/prisma/client";
import { isoNight } from "@/lib/pricing";
import { applyDailyCap } from "@/lib/revenue";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { recordNightPriceChanges, type NightPriceChange } from "../channels/price-reminders";
import { db } from "../db";
import { AppError } from "../errors";
import { livePrices, planRevenue } from "./plan";

/**
 * Gestion des revenus (Lot 12), the writes: suggestions refreshed (PENDING), accepted or rejected by an associé, the
 * automatic mode of the worker, and undo. Every price set goes to revenue_night_prices (read by the engine above every
 * rule), is written in revenue_price_changes (before / after, who, batch) and in the « prix à reporter » of the home's
 * connected platforms (lib/server/channels/price-reminders.ts), and is audited — all in one transaction.
 */

const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const TX = { timeout: 60_000, maxWait: 10_000 };

interface NightWrite {
  night: string;
  priceCents: number;
  minNights: number | null;
  suggestionId: string | null;
}

/**
 * Sets the revenue prices of nights of one home: rows, journal (batchId), platform reminders. Returns the number of
 * nights whose live price or minimum stay changed.
 */
async function writeNights(
  tx: Prisma.TransactionClient,
  organizationId: string,
  listing: { id: string; title: string; priceCents: number; cleaningFeeCents: number; minNights: number },
  writes: readonly NightWrite[],
  origin: "ACCEPTED" | "AUTO",
  actorId: string | null,
  batchId: string,
): Promise<number> {
  if (!writes.length) return 0;
  const nights = writes.map((w) => w.night);
  const [before, rows] = await Promise.all([
    livePrices(tx, organizationId, listing, nights),
    tx.revenueNightPrice.findMany({ where: { organizationId, listingId: listing.id, night: { in: nights.map(asDate) } }, select: { night: true, priceCents: true, minNights: true } }),
  ]);
  const rowOf = new Map(rows.map((r) => [isoNight(r.night), r]));
  const reminders: NightPriceChange[] = [];
  let changed = 0;
  for (const w of writes) {
    const row = rowOf.get(w.night) ?? null;
    if (row && row.priceCents === w.priceCents && row.minNights === w.minNights) continue;
    const live = before.get(w.night)!;
    await tx.revenueNightPrice.upsert({
      where: { listingId_night: { listingId: listing.id, night: asDate(w.night) } },
      create: { organizationId, listingId: listing.id, night: asDate(w.night), priceCents: w.priceCents, minNights: w.minNights, origin },
      update: { priceCents: w.priceCents, minNights: w.minNights, origin },
    });
    await tx.revenuePriceChange.create({
      data: {
        organizationId,
        listingId: listing.id,
        night: asDate(w.night),
        beforeCents: row?.priceCents ?? null,
        beforeMinNights: row?.minNights ?? null,
        afterCents: w.priceCents,
        afterMinNights: w.minNights,
        liveBeforeCents: live.cents,
        liveAfterCents: w.priceCents,
        origin,
        suggestionId: w.suggestionId,
        batchId,
        actorId,
      },
    });
    reminders.push({ night: w.night, beforeCents: live.cents, beforeMinNights: row?.minNights ?? null, afterCents: w.priceCents, afterMinNights: w.minNights });
    changed++;
  }
  await recordNightPriceChanges(tx, organizationId, listing.id, listing.title, reminders);
  return changed;
}

const listingSelect = { id: true, title: true, priceCents: true, cleaningFeeCents: true, minNights: true } as const;

/**
 * Recomputes the suggestions to validate of the managed homes in SUGGEST mode (all of them, or `listingIds`): their
 * PENDING suggestions are replaced by the new ones. Returns the number of suggestions.
 */
export async function refreshSuggestions(organizationId: string, today: string, opts: { listingIds?: readonly string[] } = {}): Promise<{ homes: number; suggestions: number }> {
  const plans = (await planRevenue(organizationId, today, opts)).filter((p) => p.mode === "SUGGEST");
  let suggestions = 0;
  for (const p of plans) {
    await db.$transaction(async (tx) => {
      await tx.revenueSuggestion.deleteMany({ where: { organizationId, listingId: p.listingId, status: "PENDING" } });
      await tx.revenueSuggestion.createMany({
        data: p.nights.map((n) => ({
          organizationId,
          listingId: p.listingId,
          night: asDate(n.night),
          currentCents: n.currentCents,
          suggestedCents: n.suggestedCents,
          currentMinNights: n.currentMinNights,
          suggestedMinNights: n.suggestedMinNights,
          reasons: n.reasons as unknown as Prisma.InputJsonArray,
          computedOn: asDate(today),
        })),
      });
    }, TX);
    suggestions += p.nights.length;
  }
  return { homes: plans.length, suggestions };
}

/** Refreshes the suggestions as an associé asked (« Recalculer »), audited. */
export async function refreshSuggestionsAs(actor: Authorized, today: string, listingId?: string): Promise<{ homes: number; suggestions: number }> {
  if (listingId) {
    const ok = await db.revenueListing.findFirst({ where: { listingId, organizationId: actor.organizationId }, select: { listingId: true } });
    if (!ok) throw new AppError(404, "NOT_FOUND", "Logement introuvable.");
  }
  const r = await refreshSuggestions(actor.organizationId, today, listingId ? { listingIds: [listingId] } : {});
  await recordAudit(db, { organizationId: actor.organizationId, actorId: actor.user.id, action: "revenue.suggestions_computed", targetType: listingId ? "listing" : "organization", targetId: listingId ?? actor.organizationId, details: r });
  return r;
}

/** The PENDING suggestions of the caller's organization among `ids` (others are ignored), with their home. */
async function pendingOf(tx: Prisma.TransactionClient, organizationId: string, ids: readonly string[]) {
  return tx.revenueSuggestion.findMany({
    where: { organizationId, id: { in: [...ids] }, status: "PENDING" },
    select: { id: true, listingId: true, night: true, suggestedCents: true, suggestedMinNights: true },
    orderBy: [{ listingId: "asc" }, { night: "asc" }],
  });
}

const MAX_IDS = 1_000;

function checkIds(ids: readonly string[]) {
  if (!ids.length) throw new AppError(422, "EMPTY", "Choisissez au moins une suggestion.");
  if (ids.length > MAX_IDS) throw new AppError(422, "TOO_MANY", "Trop de suggestions à la fois.");
}

/**
 * Accepts suggestions (PENDING, of the caller's organization; past nights are skipped): their price and minimum stay
 * become the nights' revenue prices. One batch (undo at once). Returns the batch and the counts.
 */
export async function acceptSuggestions(actor: Authorized, ids: readonly string[], today: string): Promise<{ batchId: string; accepted: number; changed: number }> {
  checkIds(ids);
  const organizationId = actor.organizationId;
  const batchId = randomUUID();
  return db.$transaction(async (tx) => {
    const found = (await pendingOf(tx, organizationId, ids)).filter((s) => isoNight(s.night) >= today);
    if (!found.length) throw new AppError(404, "NOT_FOUND", "Suggestion introuvable ou déjà traitée.");
    let changed = 0;
    for (const listingId of [...new Set(found.map((s) => s.listingId))]) {
      const listing = await tx.listing.findFirstOrThrow({ where: { id: listingId, organizationId }, select: listingSelect });
      const mine = found.filter((s) => s.listingId === listingId);
      changed += await writeNights(
        tx,
        organizationId,
        listing,
        mine.map((s) => ({ night: isoNight(s.night), priceCents: s.suggestedCents, minNights: s.suggestedMinNights, suggestionId: s.id })),
        "ACCEPTED",
        actor.user.id,
        batchId,
      );
      await tx.revenueSuggestion.updateMany({
        where: { id: { in: mine.map((s) => s.id) }, status: "PENDING" },
        data: { status: "ACCEPTED", decidedAt: new Date(), decidedById: actor.user.id },
      });
      for (const s of mine) await tx.revenueSuggestion.update({ where: { id: s.id }, data: { appliedCents: s.suggestedCents } });
    }
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "revenue.suggestions_accepted", targetType: "organization", targetId: organizationId, details: { batchId, count: found.length, changed, listings: [...new Set(found.map((s) => s.listingId))] } });
    return { batchId, accepted: found.length, changed };
  }, TX);
}

/** Accepts every PENDING suggestion of one home. */
export async function acceptAllSuggestions(actor: Authorized, listingId: string, today: string) {
  const ids = (await db.revenueSuggestion.findMany({ where: { organizationId: actor.organizationId, listingId, status: "PENDING" }, select: { id: true }, take: MAX_IDS })).map((s) => s.id);
  if (!ids.length) throw new AppError(404, "NOT_FOUND", "Aucune suggestion à valider pour ce logement.");
  return acceptSuggestions(actor, ids, today);
}

/** Rejects suggestions: they stay in the history and the same suggestion isn't made again for that night. */
export async function rejectSuggestions(actor: Authorized, ids: readonly string[]): Promise<{ rejected: number }> {
  checkIds(ids);
  return db.$transaction(async (tx) => {
    const found = await pendingOf(tx, actor.organizationId, ids);
    if (!found.length) throw new AppError(404, "NOT_FOUND", "Suggestion introuvable ou déjà traitée.");
    await tx.revenueSuggestion.updateMany({ where: { id: { in: found.map((s) => s.id) } }, data: { status: "REJECTED", decidedAt: new Date(), decidedById: actor.user.id } });
    await recordAudit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "revenue.suggestions_rejected", targetType: "organization", targetId: actor.organizationId, details: { count: found.length, listings: [...new Set(found.map((s) => s.listingId))] } });
    return { rejected: found.length };
  }, TX);
}

/**
 * The automatic mode (worker's daily job; « Appliquer maintenant » too): for each home in AUTO mode not yet run
 * today, moves each night's live price toward its suggestion by at most the home's daily cap (applyDailyCap: within
 * [floor, ceiling]), sets the suggested minimum stay, journals it (origin AUTO, actor null) and reports it to the
 * platforms. Idempotent: a home runs once a day (lastAutoRunOn, claimed in the transaction), so a second run the same
 * day changes nothing.
 */
export async function runAutoPricing(today: string, opts: { organizationId?: string } = {}): Promise<{ homes: number; nights: number; skipped: number }> {
  const auto = await db.revenueListing.findMany({
    where: { mode: "AUTO", ...(opts.organizationId && { organizationId: opts.organizationId }), listing: { category: "HOME" } },
    select: { listingId: true, organizationId: true, lastAutoRunOn: true },
    orderBy: { listingId: "asc" },
  });
  let homes = 0;
  let nights = 0;
  let skipped = 0;
  for (const a of auto) {
    if (a.lastAutoRunOn && isoNight(a.lastAutoRunOn) === today) {
      skipped++;
      continue;
    }
    const done = await db.$transaction(async (tx) => {
      // Claim the day first: a concurrent run of the same home finds it claimed and does nothing.
      const claimed = await tx.revenueListing.updateMany({
        where: { listingId: a.listingId, organizationId: a.organizationId, mode: "AUTO", OR: [{ lastAutoRunOn: null }, { lastAutoRunOn: { not: asDate(today) } }] },
        data: { lastAutoRunOn: asDate(today) },
      });
      if (claimed.count === 0) return null;
      const [plan] = await planRevenue(a.organizationId, today, { listingIds: [a.listingId], tx });
      if (!plan) return 0;
      const listing = await tx.listing.findFirstOrThrow({ where: { id: a.listingId, organizationId: a.organizationId }, select: listingSelect });
      const bounds = { floorCents: plan.floorCents, ceilingCents: plan.ceilingCents };
      const batchId = randomUUID();
      const writes = plan.nights.map((n) => ({ ...n, applied: applyDailyCap(n.currentCents, n.suggestedCents, plan.maxDailyChangeBps, bounds) }));
      const effective = writes.filter((w) => w.applied !== w.currentCents || w.targetMinNights !== w.currentMinNights);
      await tx.revenueSuggestion.deleteMany({ where: { organizationId: a.organizationId, listingId: a.listingId, status: "PENDING" } });
      const created = await tx.revenueSuggestion.createManyAndReturn({
        data: effective.map((w) => ({
          organizationId: a.organizationId,
          listingId: a.listingId,
          night: asDate(w.night),
          currentCents: w.currentCents,
          suggestedCents: w.suggestedCents,
          currentMinNights: w.currentMinNights,
          suggestedMinNights: w.suggestedMinNights,
          reasons: w.reasons as unknown as Prisma.InputJsonArray,
          status: "APPLIED" as const,
          appliedCents: w.applied,
          computedOn: asDate(today),
          decidedAt: new Date(),
        })),
        select: { id: true, night: true },
      });
      const idOf = new Map(created.map((c) => [isoNight(c.night), c.id]));
      const changed = await writeNights(
        tx,
        a.organizationId,
        listing,
        effective.map((w) => ({ night: w.night, priceCents: w.applied, minNights: w.suggestedMinNights, suggestionId: idOf.get(w.night) ?? null })),
        "AUTO",
        null,
        batchId,
      );
      if (changed) await recordAudit(tx, { organizationId: a.organizationId, actorId: null, action: "revenue.auto_applied", targetType: "listing", targetId: a.listingId, details: { batchId, nights: changed, day: today } });
      return changed;
    }, TX);
    if (done === null) skipped++;
    else {
      homes++;
      nights += done;
    }
  }
  return { homes, nights, skipped };
}

/**
 * Undoes a batch of changes (an acceptance, one automatic run of a home) of the caller's organization: each night
 * goes back to its revenue price before (or to none). Refused when a night changed again since (undo the later change
 * first). Past nights are left as they are. Journaled (origin UNDO) and reported to the platforms.
 */
export async function undoBatch(actor: Authorized, batchId: string, today: string): Promise<{ undone: number }> {
  const organizationId = actor.organizationId;
  return db.$transaction(async (tx) => {
    const changes = await tx.revenuePriceChange.findMany({ where: { organizationId, batchId, undoneAt: null, origin: { not: "UNDO" } }, orderBy: [{ listingId: "asc" }, { night: "asc" }] });
    const open = changes.filter((c) => isoNight(c.night) >= today);
    if (!open.length) throw new AppError(404, "NOT_FOUND", "Modification introuvable ou déjà annulée.");
    const undoId = randomUUID();
    for (const listingId of [...new Set(open.map((c) => c.listingId))]) {
      const listing = await tx.listing.findFirstOrThrow({ where: { id: listingId, organizationId }, select: listingSelect });
      const mine = open.filter((c) => c.listingId === listingId);
      const rows = await tx.revenueNightPrice.findMany({ where: { organizationId, listingId, night: { in: mine.map((c) => c.night) } }, select: { night: true, priceCents: true, minNights: true } });
      const rowOf = new Map(rows.map((r) => [isoNight(r.night), r]));
      for (const c of mine) {
        const row = rowOf.get(isoNight(c.night));
        if (!row || row.priceCents !== c.afterCents || row.minNights !== c.afterMinNights) {
          throw new AppError(409, "CHANGED_SINCE", `Le prix de la nuit du ${isoNight(c.night).split("-").reverse().join("/")} a changé depuis : annulez d'abord la modification la plus récente.`);
        }
      }
      const live = await livePrices(tx, organizationId, listing, mine.map((c) => isoNight(c.night)));
      for (const c of mine) {
        if (c.beforeCents === null) await tx.revenueNightPrice.delete({ where: { listingId_night: { listingId, night: c.night } } });
        else await tx.revenueNightPrice.update({ where: { listingId_night: { listingId, night: c.night } }, data: { priceCents: c.beforeCents, minNights: c.beforeMinNights, origin: "ACCEPTED" } });
      }
      const after = await livePrices(tx, organizationId, listing, mine.map((c) => isoNight(c.night)));
      for (const c of mine) {
        const n = isoNight(c.night);
        await tx.revenuePriceChange.create({
          data: {
            organizationId,
            listingId,
            night: c.night,
            beforeCents: c.afterCents,
            beforeMinNights: c.afterMinNights,
            afterCents: c.beforeCents,
            afterMinNights: c.beforeMinNights,
            liveBeforeCents: live.get(n)!.cents,
            liveAfterCents: after.get(n)!.cents,
            origin: "UNDO",
            batchId: undoId,
            actorId: actor.user.id,
          },
        });
      }
      await tx.revenuePriceChange.updateMany({ where: { id: { in: mine.map((c) => c.id) } }, data: { undoneAt: new Date(), undoneById: actor.user.id } });
      await recordNightPriceChanges(
        tx,
        organizationId,
        listingId,
        listing.title,
        mine.map((c) => {
          const n = isoNight(c.night);
          return { night: n, beforeCents: live.get(n)!.cents, beforeMinNights: c.afterMinNights, afterCents: after.get(n)!.cents, afterMinNights: c.beforeMinNights };
        }),
      );
    }
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "revenue.change_undone", targetType: "organization", targetId: organizationId, details: { batchId, undoBatchId: undoId, nights: open.length } });
    return { undone: open.length };
  }, TX);
}
