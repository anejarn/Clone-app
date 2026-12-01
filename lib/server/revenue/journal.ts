import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { PriceChangeTarget, RevenueChangeOrigin } from "@/lib/generated/prisma/enums";
import { MAX_STAY_NIGHTS } from "@/lib/listing/stay";
import { addNights, isoNight, MIN_NIGHTLY_CENTS } from "@/lib/pricing";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { recordListingPriceChange, recordNightPriceChanges } from "../channels/price-reminders";
import { db } from "../db";
import { AppError } from "../errors";
import { listingSelect, writeNights } from "./apply";
import { livePrices } from "./plan";

/**
 * The price journal (V2-4, extending Lot 12's revenue_price_changes): every price change — a night's revenue price
 * (suggestion accepted, automatic mode, typed by hand, sent by the external tool), a home's base price / minimum stay
 * / cleaning fee (Biens), a season or event (Prix) — with before / after, who (or which tool) and why, and its undo.
 *
 * Undo = a new journaled change (origin UNDO, undoOfBatchId) putting back what was there before the batch, and the
 * batch marked undone. It is refused (409 CHANGED_SINCE) when a LATER change, not undone, touched the same thing:
 * the same night of the same home (NIGHT), the same home's base values (LISTING), the same rule (RULE) — undo that one
 * first; and, as a safety net, when the value is no longer the one the batch set. Past nights are left as they are.
 */

const TX = { timeout: 60_000, maxWait: 10_000 };
const frDay = (iso: string) => iso.split("-").reverse().join("/");

/** JSON with sorted keys: a snapshot read back from jsonb (keys reordered) compares equal to the one written. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

export interface ListingPriceValues {
  priceCents: number;
  minNights: number;
  cleaningFeeCents: number;
}

const sameValues = (a: ListingPriceValues, b: ListingPriceValues) => a.priceCents === b.priceCents && a.minNights === b.minNights && a.cleaningFeeCents === b.cleaningFeeCents;

function valuesOf(json: unknown): ListingPriceValues | null {
  if (!json || typeof json !== "object") return null;
  const o = json as Record<string, unknown>;
  return Number.isInteger(o.priceCents) && Number.isInteger(o.minNights) && Number.isInteger(o.cleaningFeeCents)
    ? { priceCents: o.priceCents as number, minNights: o.minNights as number, cleaningFeeCents: o.cleaningFeeCents as number }
    : null;
}

interface JournalMeta {
  organizationId: string;
  actorId: string | null;
  reason?: string;
  origin?: RevenueChangeOrigin;
  batchId?: string;
  undoOfBatchId?: string | null;
}

/** A home's base values changed (Biens): journaled when one of them really changed. */
export async function journalListingChange(tx: Prisma.TransactionClient, m: JournalMeta & { listingId: string; before: ListingPriceValues; after: ListingPriceValues }): Promise<boolean> {
  if (sameValues(m.before, m.after)) return false;
  await tx.revenuePriceChange.create({
    data: {
      organizationId: m.organizationId,
      target: "LISTING",
      listingId: m.listingId,
      beforeCents: m.before.priceCents,
      afterCents: m.after.priceCents,
      beforeMinNights: m.before.minNights,
      afterMinNights: m.after.minNights,
      beforeData: { ...m.before },
      afterData: { ...m.after },
      origin: m.origin ?? "MANUAL",
      reason: (m.reason ?? "").slice(0, 1000),
      batchId: m.batchId ?? randomUUID(),
      undoOfBatchId: m.undoOfBatchId ?? null,
      actorId: m.actorId,
    },
  });
  return true;
}

/** A season or event created (before null), changed or deleted (after null) in Prix. */
export async function journalRuleChange(tx: Prisma.TransactionClient, m: JournalMeta & { ruleId: string; before: Prisma.InputJsonObject | null; after: Prisma.InputJsonObject | null }): Promise<void> {
  if (m.before && m.after && canonical(m.before) === canonical(m.after)) return;
  await tx.revenuePriceChange.create({
    data: {
      organizationId: m.organizationId,
      target: "RULE",
      ruleId: m.ruleId,
      beforeData: m.before ?? undefined,
      afterData: m.after ?? undefined,
      origin: m.origin ?? "MANUAL",
      reason: (m.reason ?? "").slice(0, 1000),
      batchId: m.batchId ?? randomUUID(),
      undoOfBatchId: m.undoOfBatchId ?? null,
      actorId: m.actorId,
    },
  });
}

// ---------- Manual night prices ----------

export interface ManualNightInput {
  /** First and last night (included), yyyy-MM-dd. */
  from: string;
  to: string;
  priceCents: number;
  /** A minimum stay for these nights, or null (unchanged: the home's, raised by Prix). */
  minNights: number | null;
  reason: string;
}

export const MAX_MANUAL_NIGHTS = 366;

/**
 * An associé sets the price of nights of a home by hand (Revenus → a home → « Fixer le prix de nuits »): written as the
 * nights' revenue price (above every season and event), journaled MANUAL with the reason (required), reported to the
 * platforms. Within the home's floor and ceiling when it is under revenue management.
 */
export async function setManualNightPrices(actor: Authorized, listingId: string, input: ManualNightInput, today: string): Promise<{ batchId: string; changed: number }> {
  const organizationId = actor.organizationId;
  const reason = input.reason.trim();
  if (!reason) throw new AppError(422, "REASON_REQUIRED", "Indiquez la raison du changement.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.from) || !/^\d{4}-\d{2}-\d{2}$/.test(input.to) || input.to < input.from) throw new AppError(422, "INVALID_DATES", "Dates invalides.");
  if (input.from < today) throw new AppError(422, "INVALID_DATES", "Les nuits passées ne changent plus de prix.");
  const nights: string[] = [];
  for (let n = input.from; n <= input.to; n = addNights(n, 1)) {
    nights.push(n);
    if (nights.length > MAX_MANUAL_NIGHTS) throw new AppError(422, "INVALID_DATES", `${MAX_MANUAL_NIGHTS} nuits au maximum à la fois.`);
  }
  if (!Number.isInteger(input.priceCents) || input.priceCents < MIN_NIGHTLY_CENTS || input.priceCents > 100_000_000) throw new AppError(422, "INVALID_PRICE", "Prix invalide.");
  if (input.minNights !== null && (!Number.isInteger(input.minNights) || input.minNights < 1 || input.minNights > MAX_STAY_NIGHTS)) {
    throw new AppError(422, "INVALID_MIN_NIGHTS", `Le séjour minimum va de 1 à ${MAX_STAY_NIGHTS} nuits.`);
  }
  const batchId = randomUUID();
  return db.$transaction(async (tx) => {
    const listing = await tx.listing.findFirst({ where: { id: listingId, organizationId, category: "HOME" }, select: { ...listingSelect, revenueListing: { select: { floorCents: true, ceilingCents: true } } } });
    if (!listing) throw new AppError(404, "NOT_FOUND", "Logement introuvable.");
    const b = listing.revenueListing;
    if (b && (input.priceCents < b.floorCents || input.priceCents > b.ceilingCents)) throw new AppError(422, "OUT_OF_BOUNDS", "Le prix doit rester entre le prix plancher et le prix plafond du logement.");
    const changed = await writeNights(
      tx,
      organizationId,
      listing,
      nights.map((night) => ({ night, priceCents: input.priceCents, minNights: input.minNights, suggestionId: null })),
      { origin: "MANUAL", actorId: actor.user.id, batchId, reason: reason.slice(0, 1000) },
    );
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "revenue.manual_prices", targetType: "listing", targetId: listingId, details: { batchId, from: input.from, to: input.to, priceCents: input.priceCents, minNights: input.minNights, changed } });
    return { batchId, changed };
  }, TX);
}

// ---------- Undo ----------

type Change = Prisma.RevenuePriceChangeGetPayload<object>;

const ORIGIN_FR: Record<RevenueChangeOrigin, string> = { ACCEPTED: "suggestions acceptées", AUTO: "mode automatique", UNDO: "annulation", MANUAL: "saisie à la main", IMPORT: "outil externe" };

/** The later changes, not undone, of what a batch's changes touched (see the module's comment). */
async function laterChanges(tx: Prisma.TransactionClient, organizationId: string, batchId: string, changes: readonly Change[]): Promise<{ change: Change; later: Change } | null> {
  const since = changes.reduce((t, c) => (c.createdAt < t ? c.createdAt : t), changes[0].createdAt);
  const nightChanges = changes.filter((c) => c.target === "NIGHT");
  const or: Prisma.RevenuePriceChangeWhereInput[] = [];
  if (nightChanges.length) or.push({ target: "NIGHT", listingId: { in: [...new Set(nightChanges.map((c) => c.listingId!))] }, night: { in: nightChanges.map((c) => c.night!) } });
  const listingIds = changes.filter((c) => c.target === "LISTING").map((c) => c.listingId!);
  if (listingIds.length) or.push({ target: "LISTING", listingId: { in: listingIds } });
  const ruleIds = changes.filter((c) => c.target === "RULE").map((c) => c.ruleId!);
  if (ruleIds.length) or.push({ target: "RULE", ruleId: { in: ruleIds } });
  const candidates = await tx.revenuePriceChange.findMany({
    where: { organizationId, batchId: { not: batchId }, createdAt: { gt: since }, origin: { not: "UNDO" }, undoneAt: null, OR: or },
    orderBy: { createdAt: "asc" },
  });
  for (const c of changes) {
    const later = candidates.find(
      (l) =>
        l.target === c.target &&
        l.createdAt > c.createdAt &&
        (c.target === "NIGHT" ? l.listingId === c.listingId && isoNight(l.night!) === isoNight(c.night!) : c.target === "LISTING" ? l.listingId === c.listingId : l.ruleId === c.ruleId),
    );
    if (later) return { change: c, later };
  }
  return null;
}

function laterMessage(c: Change, later: Change, ruleName: string | null): string {
  const how = ORIGIN_FR[later.origin];
  if (c.target === "NIGHT") return `Le prix de la nuit du ${frDay(isoNight(c.night!))} a été modifié depuis (${how}) : annulez d'abord cette modification plus récente.`;
  if (c.target === "LISTING") return `Le prix de base de ce logement a été modifié depuis (${how}) : annulez d'abord cette modification plus récente.`;
  return `La règle « ${ruleName ?? "?"} » a été modifiée depuis (${how}) : annulez d'abord cette modification plus récente.`;
}

const ruleNameOf = (c: Change) => {
  const d = (c.afterData ?? c.beforeData) as { name?: unknown } | null;
  return typeof d?.name === "string" ? d.name : null;
};

/**
 * Undoes a batch of the caller's organization (any target). Returns the number of changes undone. Journaled (UNDO,
 * undoOfBatchId), reported to the platforms, audited.
 */
export async function undoBatch(actor: Authorized, batchId: string, today: string): Promise<{ undone: number }> {
  const organizationId = actor.organizationId;
  return db.$transaction(async (tx) => {
    const all = await tx.revenuePriceChange.findMany({ where: { organizationId, batchId, undoneAt: null, origin: { not: "UNDO" } }, orderBy: [{ listingId: "asc" }, { night: "asc" }] });
    const open = all.filter((c) => c.target !== "NIGHT" || isoNight(c.night!) >= today);
    if (!open.length) throw new AppError(404, "NOT_FOUND", "Modification introuvable ou déjà annulée.");
    const conflict = await laterChanges(tx, organizationId, batchId, open);
    if (conflict) throw new AppError(409, "CHANGED_SINCE", laterMessage(conflict.change, conflict.later, ruleNameOf(conflict.change)));
    const undoId = randomUUID();
    const meta = { organizationId, actorId: actor.user.id, origin: "UNDO" as const, batchId: undoId, undoOfBatchId: batchId, reason: "Annulation" };

    // Nights.
    const nights = open.filter((c) => c.target === "NIGHT");
    for (const listingId of [...new Set(nights.map((c) => c.listingId!))]) {
      const listing = await tx.listing.findFirstOrThrow({ where: { id: listingId, organizationId }, select: listingSelect });
      const mine = nights.filter((c) => c.listingId === listingId);
      const rows = await tx.revenueNightPrice.findMany({ where: { organizationId, listingId, night: { in: mine.map((c) => c.night!) } }, select: { night: true, priceCents: true, minNights: true } });
      const rowOf = new Map(rows.map((r) => [isoNight(r.night), r]));
      for (const c of mine) {
        const row = rowOf.get(isoNight(c.night!));
        const now = row ? { cents: row.priceCents, min: row.minNights } : null;
        const expected = c.afterCents === null ? null : { cents: c.afterCents, min: c.afterMinNights };
        if (JSON.stringify(now) !== JSON.stringify(expected)) {
          throw new AppError(409, "CHANGED_SINCE", `Le prix de la nuit du ${frDay(isoNight(c.night!))} a changé depuis : annulez d'abord la modification la plus récente.`);
        }
      }
      const ns = mine.map((c) => isoNight(c.night!));
      const live = await livePrices(tx, organizationId, listing, ns);
      for (const c of mine) {
        const key = { listingId_night: { listingId, night: c.night! } };
        if (c.beforeCents === null) await tx.revenueNightPrice.delete({ where: key });
        else await tx.revenueNightPrice.upsert({ where: key, update: { priceCents: c.beforeCents, minNights: c.beforeMinNights, origin: "MANUAL" }, create: { organizationId, listingId, night: c.night!, priceCents: c.beforeCents, minNights: c.beforeMinNights, origin: "MANUAL" } });
      }
      const after = await livePrices(tx, organizationId, listing, ns);
      await tx.revenuePriceChange.createMany({
        data: mine.map((c) => {
          const n = isoNight(c.night!);
          return {
            organizationId,
            target: "NIGHT" as const,
            listingId,
            night: c.night!,
            beforeCents: c.afterCents,
            beforeMinNights: c.afterMinNights,
            afterCents: c.beforeCents,
            afterMinNights: c.beforeMinNights,
            liveBeforeCents: live.get(n)!.cents,
            liveAfterCents: after.get(n)!.cents,
            origin: "UNDO" as const,
            reason: meta.reason,
            batchId: undoId,
            undoOfBatchId: batchId,
            actorId: actor.user.id,
          };
        }),
      });
      await recordNightPriceChanges(
        tx,
        organizationId,
        listingId,
        listing.title,
        mine.map((c) => {
          const n = isoNight(c.night!);
          return { night: n, beforeCents: live.get(n)!.cents, beforeMinNights: c.afterMinNights, afterCents: after.get(n)!.cents, afterMinNights: c.beforeMinNights };
        }),
      );
    }

    // A home's base values.
    for (const c of open.filter((x) => x.target === "LISTING")) {
      const before = valuesOf(c.beforeData);
      const expected = valuesOf(c.afterData);
      const current = await tx.listing.findFirst({ where: { id: c.listingId!, organizationId }, select: { title: true, priceCents: true, minNights: true, cleaningFeeCents: true } });
      if (!current || !before || !expected) throw new AppError(404, "NOT_FOUND", "Logement introuvable.");
      if (!sameValues(current, expected)) throw new AppError(409, "CHANGED_SINCE", "Le prix de base de ce logement a changé depuis : annulez d'abord la modification la plus récente.");
      await tx.listing.update({ where: { id: c.listingId! }, data: before });
      await recordListingPriceChange(tx, organizationId, c.listingId!, current, before, current.title);
      await journalListingChange(tx, { ...meta, listingId: c.listingId!, before: expected, after: before });
    }

    // Seasons and events.
    const rules = open.filter((x) => x.target === "RULE");
    if (rules.length) {
      const { currentRuleSnapshot, restoreRule } = await import("../admin/prices");
      for (const c of rules) {
        const current = await currentRuleSnapshot(tx, organizationId, c.ruleId!);
        if (canonical(current) !== canonical(c.afterData ?? null)) {
          throw new AppError(409, "CHANGED_SINCE", `La règle « ${ruleNameOf(c) ?? "?"} » a changé depuis : annulez d'abord la modification la plus récente.`);
        }
        await restoreRule(tx, actor, c.ruleId!, c.beforeData ?? null);
        await journalRuleChange(tx, { ...meta, ruleId: c.ruleId!, before: (c.afterData ?? null) as Prisma.InputJsonObject | null, after: (c.beforeData ?? null) as Prisma.InputJsonObject | null });
      }
    }

    await tx.revenuePriceChange.updateMany({ where: { id: { in: open.map((c) => c.id) } }, data: { undoneAt: new Date(), undoneById: actor.user.id } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "revenue.change_undone", targetType: "organization", targetId: organizationId, details: { batchId, undoBatchId: undoId, changes: open.length } });
    return { undone: open.length };
  }, TX);
}

// ---------- The journal page ----------

export interface JournalFilters {
  listingId?: string;
  target?: PriceChangeTarget;
  origin?: RevenueChangeOrigin;
}

export interface JournalBatch {
  batchId: string;
  target: PriceChangeTarget;
  origin: RevenueChangeOrigin;
  at: Date;
  /** The associé, null when it is the worker or the tool (source). */
  actorName: string | null;
  source: string | null;
  reason: string;
  listingId: string | null;
  listingTitle: string | null;
  ruleId: string | null;
  ruleName: string | null;
  changes: number;
  /** NIGHT: first and last night. */
  first: string | null;
  last: string | null;
  /** NIGHT: a few nights' live prices; LISTING: the base values; RULE: nothing more. */
  sample: { night: string; beforeCents: number; afterCents: number }[];
  before: ListingPriceValues | null;
  after: ListingPriceValues | null;
  /** RULE: created (before null) or deleted (after null). */
  ruleEvent: "created" | "updated" | "deleted" | null;
  undoable: boolean;
  undone: boolean;
  undoOf: string | null;
}

/** The latest batches of the journal of the caller's organization (newest first), filtered. */
export async function journalBatches(organizationId: string, filters: JournalFilters, today: string, takeBatches = 40): Promise<JournalBatch[]> {
  const where: Prisma.RevenuePriceChangeWhereInput = { organizationId, ...(filters.target && { target: filters.target }), ...(filters.origin && { origin: filters.origin }), ...(filters.listingId && { listingId: filters.listingId }) };
  const heads = await batchHeads(where, takeBatches);
  if (!heads.length) return [];
  const rows = await db.revenuePriceChange.findMany({ where: { organizationId, batchId: { in: heads } }, orderBy: [{ createdAt: "desc" }, { night: "asc" }] });
  const actorIds = [...new Set(rows.flatMap((r) => (r.actorId ? [r.actorId] : [])))];
  const listingIds = [...new Set(rows.flatMap((r) => (r.listingId ? [r.listingId] : [])))];
  const [users, listings] = await Promise.all([
    actorIds.length ? db.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } }) : [],
    listingIds.length ? db.listing.findMany({ where: { organizationId, id: { in: listingIds } }, select: { id: true, title: true } }) : [],
  ]);
  const name = new Map(users.map((u) => [u.id, u.name]));
  const title = new Map(listings.map((l) => [l.id, l.title]));
  return heads.map((batchId) => {
    const list = rows.filter((r) => r.batchId === batchId);
    const h = list[0];
    const nights = list.filter((r) => r.night).map((r) => isoNight(r.night!)).sort();
    return {
      batchId,
      target: h.target,
      origin: h.origin,
      at: h.createdAt,
      actorName: h.actorId ? (name.get(h.actorId) ?? "—") : null,
      source: h.source,
      reason: h.reason,
      listingId: h.listingId,
      listingTitle: h.listingId ? (title.get(h.listingId) ?? null) : null,
      ruleId: h.ruleId,
      ruleName: h.target === "RULE" ? ruleNameOf(h) : null,
      changes: list.length,
      first: nights[0] ?? null,
      last: nights[nights.length - 1] ?? null,
      sample: list
        .filter((r) => r.target === "NIGHT")
        .slice(0, 5)
        .map((r) => ({ night: isoNight(r.night!), beforeCents: r.liveBeforeCents!, afterCents: r.liveAfterCents! })),
      before: h.target === "LISTING" ? valuesOf(h.beforeData) : null,
      after: h.target === "LISTING" ? valuesOf(h.afterData) : null,
      ruleEvent: h.target === "RULE" ? (h.beforeData === null ? "created" : h.afterData === null ? "deleted" : "updated") : null,
      undoable: h.origin !== "UNDO" && list.some((r) => !r.undoneAt && (r.target !== "NIGHT" || isoNight(r.night!) >= today)),
      undone: list.every((r) => r.undoneAt),
      undoOf: h.undoOfBatchId,
    };
  });
}

/** The batches matching `where`, newest first. */
async function batchHeads(where: Prisma.RevenuePriceChangeWhereInput, take: number): Promise<string[]> {
  const g = await db.revenuePriceChange.groupBy({ by: ["batchId"], where, _max: { createdAt: true }, orderBy: { _max: { createdAt: "desc" } }, take });
  return g.map((x) => x.batchId);
}
