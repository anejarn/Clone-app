import "server-only";
import { todayInTimeZone } from "@/lib/dates";
import type { StockCategory } from "@/lib/generated/prisma/enums";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { needsRestock } from "@/lib/quality/operations";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { createSystemTask } from "../operations/tasks";

/**
 * Stocks and consumables per home (Lot 11): linen, welcome products, cleaning products… Associés create, change and
 * delete the items (name, category, unit, minimum); the team (agents included) counts them. At or below its minimum an
 * item is « à réapprovisionner »: the count creates a restock task (Opérations, type « Autre ») once, until the count
 * is back above the minimum. Every change audited (from → to).
 */

export const STOCK_CATEGORIES: readonly StockCategory[] = ["LINEN", "AMENITIES", "CLEANING", "KITCHEN", "OTHER"];

export interface StockItemView {
  id: string;
  listingId: string;
  listingTitle: string;
  name: string;
  category: StockCategory;
  unit: string;
  quantity: number;
  minQuantity: number;
  low: boolean;
  restockTaskId: string | null;
  countedAt: string | null;
}

export async function listStock(organizationId: string, opts: { listingId?: string; lowOnly?: boolean } = {}): Promise<StockItemView[]> {
  const rows = await db.stockItem.findMany({
    where: { organizationId, ...(opts.listingId && { listingId: opts.listingId }) },
    select: { id: true, listingId: true, name: true, category: true, unit: true, quantity: true, minQuantity: true, restockTaskId: true, countedAt: true, listing: { select: { title: true } } },
    orderBy: [{ listing: { title: "asc" } }, { category: "asc" }, { name: "asc" }],
  });
  const items = rows.map((r) => ({ id: r.id, listingId: r.listingId, listingTitle: r.listing.title, name: r.name, category: r.category, unit: r.unit, quantity: r.quantity, minQuantity: r.minQuantity, low: needsRestock(r), restockTaskId: r.restockTaskId, countedAt: r.countedAt?.toISOString() ?? null }));
  return opts.lowOnly ? items.filter((i) => i.low) : items;
}

export interface StockItemInput {
  name: string;
  category: StockCategory;
  unit: string;
  minQuantity: number;
}

function clean(input: StockItemInput) {
  const name = input.name.trim();
  const unit = input.unit.trim() || "unité";
  if (name.length < 1 || name.length > 80) throw new AppError(422, "INVALID_NAME", "Nom : 1 à 80 caractères.");
  if (unit.length > 30) throw new AppError(422, "INVALID_UNIT", "Unité : 30 caractères au plus.");
  if (!STOCK_CATEGORIES.includes(input.category)) throw new AppError(422, "INVALID_CATEGORY", "Catégorie invalide.");
  if (!Number.isInteger(input.minQuantity) || input.minQuantity < 0 || input.minQuantity > 100_000) throw new AppError(422, "INVALID_QUANTITY", "Minimum invalide.");
  return { name, unit, category: input.category, minQuantity: input.minQuantity };
}

export async function addStockItem(actor: Authorized, listingId: string, input: StockItemInput & { quantity: number }): Promise<{ id: string }> {
  const { organizationId } = actor;
  const data = clean(input);
  if (!Number.isInteger(input.quantity) || input.quantity < 0 || input.quantity > 100_000) throw new AppError(422, "INVALID_QUANTITY", "Quantité invalide.");
  return db.$transaction(async (tx) => {
    const l = await tx.listing.findFirst({ where: { id: listingId, organizationId, category: "HOME" }, select: { id: true } });
    if (!l) throw new AppError(404, "NOT_FOUND", "Bien introuvable.");
    if (await tx.stockItem.findFirst({ where: { listingId, name: data.name }, select: { id: true } })) throw new AppError(409, "DUPLICATE", "Cet article existe déjà pour ce bien.");
    const item = await tx.stockItem.create({ data: { organizationId, listingId, ...data, quantity: input.quantity, countedAt: new Date(), countedById: actor.user.id }, select: { id: true } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "stock_item.created", targetType: "stock_item", targetId: item.id, details: { listingId, ...data, quantity: input.quantity } });
    return item;
  });
}

export async function updateStockItem(actor: Authorized, id: string, input: StockItemInput): Promise<void> {
  const { organizationId } = actor;
  const data = clean(input);
  await db.$transaction(async (tx) => {
    const i = await tx.stockItem.findFirst({ where: { id, organizationId }, select: { id: true } });
    if (!i) throw new AppError(404, "NOT_FOUND", "Article introuvable.");
    await tx.stockItem.update({ where: { id }, data });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "stock_item.updated", targetType: "stock_item", targetId: id, details: data });
  });
}

export async function deleteStockItem(actor: Authorized, id: string): Promise<void> {
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    const i = await tx.stockItem.findFirst({ where: { id, organizationId }, select: { id: true, name: true, listingId: true } });
    if (!i) throw new AppError(404, "NOT_FOUND", "Article introuvable.");
    await tx.stockItem.delete({ where: { id } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "stock_item.deleted", targetType: "stock_item", targetId: id, details: { listingId: i.listingId, name: i.name } });
  });
}

/** A count by the team (agents and associés). Returns whether the item is low and the restock task, if one was created. */
export async function countStock(actor: Authorized, id: string, quantity: number): Promise<{ low: boolean; restockTaskId: string | null }> {
  const { organizationId } = actor;
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 100_000) throw new AppError(422, "INVALID_QUANTITY", "Quantité invalide.");
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM "stock_items" WHERE "id" = ${id} AND "organizationId" = ${organizationId} FOR UPDATE`;
    const i = await tx.stockItem.findFirst({ where: { id, organizationId }, select: { id: true, name: true, unit: true, quantity: true, minQuantity: true, listingId: true, restockTaskId: true } });
    if (!i) throw new AppError(404, "NOT_FOUND", "Article introuvable.");
    const low = needsRestock({ quantity, minQuantity: i.minQuantity });
    let restockTaskId = low ? i.restockTaskId : null;
    if (low && restockTaskId) {
      const t = await tx.task.findFirst({ where: { id: restockTaskId, organizationId }, select: { status: true } });
      if (!t || t.status === "DONE" || t.status === "CANCELLED") restockTaskId = null;
    }
    let created: string | null = null;
    if (low && !restockTaskId) {
      created = (await createSystemTask(tx, organizationId, { listingId: i.listingId, title: `Réapprovisionner : ${i.name}`, day: todayInTimeZone(MARRAKECH_TIMEZONE), notes: `Stock compté : ${quantity} ${i.unit} (minimum ${i.minQuantity}).`, via: "stock" })).id;
      restockTaskId = created;
    }
    await tx.stockItem.update({ where: { id }, data: { quantity, countedAt: new Date(), countedById: actor.user.id, restockTaskId } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "stock_item.counted", targetType: "stock_item", targetId: id, details: { from: i.quantity, to: quantity, low, restockTaskId: created } });
    return { low, restockTaskId: created };
  });
}
