import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { CoproCallKind, CoproExpenseCategory, CoproPaymentMethod } from "@/lib/generated/prisma/enums";
import { docLocale, docMessages, fill, type DocLocale } from "@/lib/i18n/documents";
import { notifier } from "@/lib/notifications";
import { computeCall, computeRegularisation, ownersAt, ownershipSegments, provisionalAmounts, type LotTantiemes, type OwnerShare, type OwnershipPeriod, type OwnershipSegment, checkKey, checkOwnerShares } from "@/lib/syndic/allocation";
import { addDays, periodLabel, periodStart } from "@/lib/syndic/params";
import { collectionRateBps, ownerAccount, type AccountResult } from "@/lib/syndic/payments";
import { callItemLines, type CoproExportRow } from "@/lib/syndic/export";
import { reminderDue } from "@/lib/syndic/reminders";
import { formatStatementMad, isoToFr } from "@/lib/finance/statement-pdf";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { dayOf, findCopro, isIsoDay, isoOf, lotCollator, syndicAudit, text, todayIso } from "./common";
import { dropCoproFile, putCoproFile } from "./files";

/**
 * The copropriété's accounts (V2-5), strictly apart from the organization's own finances: budgets, appels de charges,
 * payments, reminders, supplier invoices live in the copro_* tables only and are never read by Sigma's journal, owner
 * statements or dashboards (lib/server/finance, lib/server/dashboard). Amounts are integer centimes; every share is
 * computed by lib/syndic/allocation.ts (exact, largest remainder) and every balance by lib/syndic/payments.ts (oldest
 * call first). Writes are associés only (the pages check it) and audited.
 */

export const EXPENSE_CATEGORIES = ["MAINTENANCE", "CLEANING", "ELECTRICITY", "WATER", "ELEVATOR", "POOL", "GARDEN", "SECURITY", "INSURANCE", "MANAGEMENT_FEES", "WORKS", "OTHER"] as const satisfies readonly CoproExpenseCategory[];
export const PAYMENT_METHODS = ["TRANSFER", "CHEQUE", "CASH"] as const satisfies readonly CoproPaymentMethod[];
const MAX_CENTS = 100_000_000_000;

// ---------- Budgets ----------

export async function createBudget(actor: Authorized, coproprieteId: string, year: number, copyFrom: boolean): Promise<{ id: string }> {
  if (!Number.isSafeInteger(year) || year < 2000 || year > 2200) throw new AppError(422, "INVALID_FIELD", "Année invalide.");
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    const copro = await findCopro(organizationId, coproprieteId, tx);
    if (await tx.coproBudget.count({ where: { coproprieteId, year } })) throw new AppError(409, "DUPLICATE", "Un budget existe déjà pour cette année.");
    const b = await tx.coproBudget.create({ data: { organizationId, coproprieteId, year, worksFundBps: copro.worksFundBps }, select: { id: true } });
    if (copyFrom) {
      const prev = await tx.coproBudget.findFirst({ where: { coproprieteId, year: { lt: year } }, orderBy: { year: "desc" }, select: { lines: { select: { category: true, label: true, keyId: true, amountCents: true } } } });
      if (prev?.lines.length) await tx.coproBudgetLine.createMany({ data: prev.lines.map((l) => ({ ...l, organizationId, budgetId: b.id })) });
    }
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.budget_created", "copro_budget", b.id, { year, copied: copyFrom });
    return b;
  });
}

async function draftBudget(tx: Prisma.TransactionClient, organizationId: string, coproprieteId: string, budgetId: string) {
  const b = await tx.coproBudget.findFirst({ where: { id: budgetId, coproprieteId, organizationId }, select: { id: true, status: true, year: true } });
  if (!b) throw new AppError(404, "NOT_FOUND", "Budget introuvable.");
  if (b.status !== "DRAFT") throw new AppError(409, "BUDGET_ADOPTED", "Ce budget est voté : ses lignes ne se modifient plus.");
  return b;
}

export async function addBudgetLine(actor: Authorized, coproprieteId: string, budgetId: string, input: { category: CoproExpenseCategory; label: string; keyId: string; amountCents: number }) {
  if (!(EXPENSE_CATEGORIES as readonly string[]).includes(input.category)) throw new AppError(422, "INVALID_FIELD", "Catégorie invalide.");
  const label = text(input.label, 1, 160, "Libellé : 1 à 160 caractères.");
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents < 0 || input.amountCents > MAX_CENTS) throw new AppError(422, "INVALID_AMOUNT", "Montant invalide.");
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    await draftBudget(tx, organizationId, coproprieteId, budgetId);
    if (!(await tx.coproKey.count({ where: { id: input.keyId, coproprieteId } }))) throw new AppError(404, "NOT_FOUND", "Clé de répartition introuvable.");
    const l = await tx.coproBudgetLine.create({ data: { organizationId, budgetId, category: input.category, label, keyId: input.keyId, amountCents: input.amountCents }, select: { id: true } });
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.budget_line_added", "copro_budget", budgetId, { lineId: l.id, category: input.category, amountCents: input.amountCents });
    return l;
  });
}

export async function deleteBudgetLine(actor: Authorized, coproprieteId: string, budgetId: string, lineId: string) {
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    await draftBudget(tx, organizationId, coproprieteId, budgetId);
    const l = await tx.coproBudgetLine.findFirst({ where: { id: lineId, budgetId }, select: { id: true, amountCents: true } });
    if (!l) throw new AppError(404, "NOT_FOUND", "Ligne de budget introuvable.");
    await tx.coproBudgetLine.delete({ where: { id: l.id } });
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.budget_line_deleted", "copro_budget", budgetId, { lineId, amountCents: l.amountCents });
  });
}

export async function setBudgetWorksFund(actor: Authorized, coproprieteId: string, budgetId: string, worksFundBps: number) {
  if (!Number.isSafeInteger(worksFundBps) || worksFundBps < 0 || worksFundBps > 10_000) throw new AppError(422, "INVALID_FIELD", "Taux du fonds de travaux invalide.");
  await db.$transaction(async (tx) => {
    await draftBudget(tx, actor.organizationId, coproprieteId, budgetId);
    await tx.coproBudget.update({ where: { id: budgetId }, data: { worksFundBps } });
    await syndicAudit(tx, actor, actor.organizationId, coproprieteId, "syndic.budget_line_added", "copro_budget", budgetId, { worksFundBps });
  });
}

/** Adopted (as voted by the AG): lines frozen; the keys it uses must be valid. */
export async function adoptBudget(actor: Authorized, coproprieteId: string, budgetId: string) {
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    const b = await draftBudget(tx, organizationId, coproprieteId, budgetId);
    const lines = await tx.coproBudgetLine.findMany({ where: { budgetId }, select: { keyId: true, amountCents: true } });
    if (lines.length === 0) throw new AppError(422, "EMPTY_BUDGET", "Ajoutez au moins une ligne au budget.");
    await assertKeysValid(tx, coproprieteId, [...new Set(lines.map((l) => l.keyId))]);
    await tx.coproBudget.update({ where: { id: b.id }, data: { status: "ADOPTED", adoptedAt: new Date() } });
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.budget_adopted", "copro_budget", b.id, { year: b.year, totalCents: lines.reduce((s, l) => s + l.amountCents, 0) });
  });
}

async function assertKeysValid(tx: Prisma.TransactionClient, coproprieteId: string, keyIds: string[]) {
  const keys = await tx.coproKey.findMany({ where: { id: { in: keyIds }, coproprieteId }, select: { name: true, totalTantiemes: true, tantiemes: { select: { tantiemes: true } } } });
  if (keys.length !== keyIds.length) throw new AppError(404, "NOT_FOUND", "Clé de répartition introuvable.");
  const bad = keys.find((k) => !checkKey(k.totalTantiemes, k.tantiemes.map((t) => t.tantiemes)).ok);
  if (bad) throw new AppError(422, "KEY_INVALID", `Les tantièmes de la clé « ${bad.name} » ne font pas ${bad.totalTantiemes} : corrigez-les avant de continuer.`);
}

// ---------- Allocation context ----------

interface AllocationContext {
  keys: Map<string, LotTantiemes[]>;
  owners: Map<string, OwnerShare[]>;
  generalKeyId: string;
  lotNumber: Map<string, string>;
  /** Every lot's dated ownership periods (past ones, then the current owners): empty when no sale was ever recorded. */
  periods: Map<string, OwnershipPeriod[]>;
}

/**
 * Keys (lots sorted by building and number) and owners (sorted by id) of a copropriété. `at` (yyyy-MM-dd, a call's
 * issue date): a lot sold since then (recorded sale) is given to its owners on that day — a call dated before the sale
 * goes to the seller, one dated the day of the sale or later to the buyer.
 */
async function allocationContext(tx: Prisma.TransactionClient, coproprieteId: string, keyIds: string[], at?: string): Promise<AllocationContext> {
  await assertKeysValid(tx, coproprieteId, keyIds);
  const [lots, keys, general] = await Promise.all([
    tx.coproLot.findMany({ where: { coproprieteId }, select: { id: true, number: true, building: { select: { name: true } }, ownerships: { select: { ownerId: true, shareBps: true, since: true }, orderBy: { ownerId: "asc" } }, ownershipPeriods: { select: { ownerId: true, shareBps: true, startDate: true, endDate: true }, orderBy: [{ endDate: "asc" }, { ownerId: "asc" }] } } }),
    tx.coproKey.findMany({ where: { id: { in: keyIds }, coproprieteId }, select: { id: true, tantiemes: { select: { lotId: true, tantiemes: true } } } }),
    tx.coproKey.findFirst({ where: { coproprieteId, kind: "GENERAL" }, select: { id: true } }),
  ]);
  if (!general) throw new AppError(422, "KEY_INVALID", "La copropriété n'a pas de clé de charges générales.");
  lots.sort((a, b) => lotCollator.compare(a.building?.name ?? "", b.building?.name ?? "") || lotCollator.compare(a.number, b.number));
  const rank = new Map(lots.map((l, i) => [l.id, i]));
  const keyMap = new Map<string, LotTantiemes[]>();
  for (const k of keys) keyMap.set(k.id, k.tantiemes.map((t) => ({ lotId: t.lotId, tantiemes: t.tantiemes })).sort((a, b) => rank.get(a.lotId)! - rank.get(b.lotId)!));
  const periods = new Map<string, OwnershipPeriod[]>();
  for (const l of lots) {
    const since = l.ownerships.map((o) => o.since).find((d) => d !== null) ?? null;
    if (!l.ownershipPeriods.length && !since) continue;
    // Past periods: the rows of one sale share their dates.
    const past = new Map<string, OwnershipPeriod & { owners: OwnerShare[] }>();
    for (const p of l.ownershipPeriods) {
      const k = isoOf(p.endDate);
      const row = past.get(k) ?? { start: p.startDate ? isoOf(p.startDate) : null, end: k, owners: [] };
      row.owners.push({ ownerId: p.ownerId, shareBps: p.shareBps });
      past.set(k, row);
    }
    const list: OwnershipPeriod[] = [...past.values()];
    if (l.ownerships.length) list.push({ start: since ? isoOf(since) : list.length ? addDays(list[list.length - 1].end!, 1) : null, end: null, owners: l.ownerships.map((o) => ({ ownerId: o.ownerId, shareBps: o.shareBps })) });
    periods.set(l.id, list);
  }
  const owners = new Map(lots.map((l) => [l.id, [...((at && periods.has(l.id) ? ownersAt(periods.get(l.id)!, at) : null) ?? l.ownerships.map((o) => ({ ownerId: o.ownerId, shareBps: o.shareBps })))]]));
  // A lot that would receive an amount must have its owners.
  for (const list of keyMap.values()) {
    for (const t of list) {
      if (t.tantiemes > 0 && !checkOwnerShares(owners.get(t.lotId) ?? [])) {
        const number = lots.find((l) => l.id === t.lotId)?.number ?? "?";
        throw new AppError(422, "OWNERS_INVALID", `Le lot ${number} n'a pas de propriétaire, ou leurs quotes-parts ne font pas 100 % : corrigez-le avant d'émettre un appel.`);
      }
    }
  }
  return { keys: keyMap, owners, generalKeyId: general.id, lotNumber: new Map(lots.map((l) => [l.id, l.number])), periods };
}

async function writeCall(
  tx: Prisma.TransactionClient,
  actor: Authorized,
  coproprieteId: string,
  call: { budgetId: string | null; kind: CoproCallKind; label: string; periodIndex: number | null; issueDate: string; dueDate: string; totalCents: number; budgetCents: number; worksFundCents: number },
  items: { lotId: string; ownerId: string; amountCents: number; budgetCents: number; worksFundCents: number; detail: Record<string, number> }[],
) {
  const { organizationId } = actor;
  const c = await tx.coproCall.create({
    data: { organizationId, coproprieteId, budgetId: call.budgetId, kind: call.kind, label: call.label, periodIndex: call.periodIndex, issueDate: dayOf(call.issueDate), dueDate: dayOf(call.dueDate), totalCents: call.totalCents, budgetCents: call.budgetCents, worksFundCents: call.worksFundCents, issuedById: actor.user.id },
    select: { id: true },
  });
  if (items.length) await tx.coproCallItem.createMany({ data: items.map((i) => ({ organizationId, callId: c.id, lotId: i.lotId, ownerId: i.ownerId, amountCents: i.amountCents, budgetCents: i.budgetCents, worksFundCents: i.worksFundCents, detail: i.detail })) });
  await syndicAudit(tx, actor, organizationId, coproprieteId, call.kind === "REGULARISATION" ? "syndic.year_closed" : "syndic.call_issued", "copro_call", c.id, { kind: call.kind, label: call.label, totalCents: call.totalCents, items: items.length });
  return c;
}

/** Tells the owners with an e-mail that a call was issued (their amount, due date); best effort. */
async function announceCall(organizationId: string, callId: string): Promise<number> {
  const call = await db.coproCall.findFirst({ where: { id: callId, organizationId }, select: { label: true, dueDate: true, copropriete: { select: { name: true } }, items: { select: { amountCents: true, owner: { select: { id: true, name: true, email: true, locale: true, user: { select: { portalLocale: true } } } } } } } });
  if (!call) return 0;
  const byOwner = new Map<string, { name: string; email: string | null; locale: string; cents: number }>();
  for (const i of call.items) {
    const o = byOwner.get(i.owner.id) ?? { name: i.owner.name, email: i.owner.email, locale: docLocale(i.owner.user?.portalLocale, i.owner.locale), cents: 0 };
    o.cents += i.amountCents;
    byOwner.set(i.owner.id, o);
  }
  let delivered = 0;
  for (const o of byOwner.values()) {
    if (!o.email || o.cents <= 0) continue;
    const m = docMessages(docLocale(o.locale)).mail.syndic.call;
    const vars = { copro: call.copropriete.name, label: call.label, amount: formatStatementMad(o.cents), date: isoToFr(isoOf(call.dueDate)) };
    const r = await notifier()
      .send({ kind: "syndic-call", to: { email: o.email, name: o.name }, subject: fill(m.subject, vars), text: fill(m.text, vars), channels: ["email"] })
      .catch(() => ({ delivered: false }));
    if (r.delivered) delivered += 1;
  }
  return delivered;
}

/** A provisional call: period `index` of the adopted budget (+ its fonds de travaux), shared by tantièmes. */
export async function issueProvisionalCall(actor: Authorized, coproprieteId: string, budgetId: string, index: number, issueDateInput?: string | null): Promise<{ id: string }> {
  const { organizationId } = actor;
  const call = await db.$transaction(async (tx) => {
    const copro = await findCopro(organizationId, coproprieteId, tx);
    const b = await tx.coproBudget.findFirst({ where: { id: budgetId, coproprieteId, organizationId }, select: { id: true, year: true, status: true, worksFundBps: true, lines: { select: { keyId: true, amountCents: true } } } });
    if (!b) throw new AppError(404, "NOT_FOUND", "Budget introuvable.");
    if (b.status !== "ADOPTED") throw new AppError(409, "BUDGET_NOT_ADOPTED", "Le budget doit être voté (adopté) avant d'émettre ses appels.");
    if (!Number.isSafeInteger(index) || index < 1 || index > copro.callsPerYear) throw new AppError(422, "INVALID_FIELD", "Période invalide.");
    if (await tx.coproCall.count({ where: { budgetId, kind: "PROVISIONAL", periodIndex: index } })) throw new AppError(409, "CALL_EXISTS", "L'appel de cette période a déjà été émis.");
    const issueDate = issueDateInput && isIsoDay(issueDateInput) ? issueDateInput : periodStart(b.year, copro.callsPerYear, index);
    const amounts = provisionalAmounts(b.lines, copro.callsPerYear, index, b.worksFundBps);
    const general = await tx.coproKey.findFirst({ where: { coproprieteId, kind: "GENERAL" }, select: { id: true } });
    if (!general) throw new AppError(422, "KEY_INVALID", "La copropriété n'a pas de clé de charges générales.");
    const ctx = await allocationContext(tx, coproprieteId, [...new Set([...amounts.byKey.keys(), ...(amounts.worksFundCents ? [general.id] : [])])], issueDate);
    const r = computeCall({ byKey: amounts.byKey, worksFund: amounts.worksFundCents ? { cents: amounts.worksFundCents, keyId: general.id } : null, keys: ctx.keys, owners: ctx.owners });
    return writeCall(tx, actor, coproprieteId, { budgetId, kind: "PROVISIONAL", label: `Provisions ${periodLabel(b.year, copro.callsPerYear, index)}`, periodIndex: index, issueDate, dueDate: addDays(issueDate, copro.paymentDueDays), totalCents: r.totalCents, budgetCents: r.budgetCents, worksFundCents: r.worksFundCents }, r.items);
  });
  await announceCall(organizationId, call.id);
  return call;
}

/** An exceptional call (e.g. works voted): an amount shared by one key. */
export async function issueExceptionalCall(actor: Authorized, coproprieteId: string, input: { label: string; keyId: string; amountCents: number; issueDate?: string | null }): Promise<{ id: string }> {
  const label = text(input.label, 3, 160, "Libellé : 3 à 160 caractères.");
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0 || input.amountCents > MAX_CENTS) throw new AppError(422, "INVALID_AMOUNT", "Montant invalide.");
  const { organizationId } = actor;
  const call = await db.$transaction(async (tx) => {
    const copro = await findCopro(organizationId, coproprieteId, tx);
    const issueDate = input.issueDate && isIsoDay(input.issueDate) ? input.issueDate : todayIso();
    const ctx = await allocationContext(tx, coproprieteId, [input.keyId], issueDate);
    const r = computeCall({ byKey: new Map([[input.keyId, input.amountCents]]), keys: ctx.keys, owners: ctx.owners });
    return writeCall(tx, actor, coproprieteId, { budgetId: null, kind: "EXCEPTIONAL", label, periodIndex: null, issueDate, dueDate: addDays(issueDate, copro.paymentDueDays), totalCents: r.totalCents, budgetCents: r.budgetCents, worksFundCents: 0 }, r.items);
  });
  await announceCall(organizationId, call.id);
  return call;
}

/** What the year actually cost, per key: invoices of the year linked to a budget line (its key), others on the general key. */
async function actualByKey(tx: Prisma.TransactionClient, coproprieteId: string, year: number, generalKeyId: string): Promise<Map<string, number>> {
  const invoices = await tx.coproInvoice.findMany({ where: { coproprieteId, invoiceDate: { gte: dayOf(`${year}-01-01`), lte: dayOf(`${year}-12-31`) } }, select: { amountCents: true, budgetLine: { select: { keyId: true } } } });
  const m = new Map<string, number>();
  for (const i of invoices) {
    const k = i.budgetLine?.keyId ?? generalKeyId;
    m.set(k, (m.get(k) ?? 0) + i.amountCents);
  }
  return m;
}

/**
 * Year-end (« clôture de l'exercice »): actual expenses of the year vs the provisions called, per key, shared by
 * tantièmes then owners (lib/syndic/allocation.ts computeRegularisation): a REGULARISATION call (items may be negative:
 * credits), and the budget CLOSED. Every provisional call of the year must have been issued. A lot sold during the
 * year (recorded sale) is regularised pro rata temporis between its successive owners (« à faire valider »).
 */
export async function closeYear(actor: Authorized, coproprieteId: string, budgetId: string, issueDateInput?: string | null): Promise<{ id: string; totalCents: number }> {
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    const copro = await findCopro(organizationId, coproprieteId, tx);
    const b = await tx.coproBudget.findFirst({ where: { id: budgetId, coproprieteId, organizationId }, select: { id: true, year: true, status: true } });
    if (!b) throw new AppError(404, "NOT_FOUND", "Budget introuvable.");
    if (b.status !== "ADOPTED") throw new AppError(409, "BUDGET_NOT_ADOPTED", "Seul un budget voté et pas encore clôturé peut être clôturé.");
    const provisional = await tx.coproCall.findMany({ where: { budgetId, kind: "PROVISIONAL" }, select: { periodIndex: true, items: { select: { lotId: true, ownerId: true, detail: true } } } });
    if (provisional.length < copro.callsPerYear) throw new AppError(409, "CALLS_MISSING", "Émettez d'abord tous les appels provisionnels de l'année.");
    const general = await tx.coproKey.findFirst({ where: { coproprieteId, kind: "GENERAL" }, select: { id: true } });
    if (!general) throw new AppError(422, "KEY_INVALID", "La copropriété n'a pas de clé de charges générales.");
    const actual = await actualByKey(tx, coproprieteId, b.year, general.id);
    const called = provisional.flatMap((c) => c.items.map((i) => ({ lotId: i.lotId, ownerId: i.ownerId, detail: (i.detail ?? {}) as Record<string, number> })));
    const keyIds = [...new Set([...actual.keys(), ...called.flatMap((c) => Object.keys(c.detail))])];
    const ctx = await allocationContext(tx, coproprieteId, keyIds.length ? keyIds : [general.id]);
    for (const k of keyIds) if (!actual.has(k)) actual.set(k, 0);
    // A lot sold (recorded sale): its actual share is split between its successive owners by the days of the year.
    const segments = new Map<string, OwnershipSegment[]>();
    for (const [lotId, list] of ctx.periods) {
      const segs = ownershipSegments(b.year, list);
      if (segs.length) segments.set(lotId, segs);
    }
    const r = computeRegularisation({ actualByKey: actual, keys: ctx.keys, owners: ctx.owners, called, segments });
    const issueDate = issueDateInput && isIsoDay(issueDateInput) ? issueDateInput : todayIso();
    const call = await writeCall(tx, actor, coproprieteId, { budgetId, kind: "REGULARISATION", label: `Régularisation ${b.year}`, periodIndex: 0, issueDate, dueDate: addDays(issueDate, copro.paymentDueDays), totalCents: r.totalCents, budgetCents: 0, worksFundCents: 0 }, r.items.map((i) => ({ ...i, budgetCents: 0, worksFundCents: 0 })));
    await tx.coproBudget.update({ where: { id: b.id }, data: { status: "CLOSED", closedAt: new Date() } });
    return { id: call.id, totalCents: r.totalCents };
  });
}

// ---------- Calls: views ----------

export async function listCalls(organizationId: string, coproprieteId: string) {
  return db.coproCall.findMany({
    where: { coproprieteId, organizationId },
    orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
    select: { id: true, kind: true, label: true, issueDate: true, dueDate: true, totalCents: true, budgetCents: true, worksFundCents: true, _count: { select: { items: true } } },
  });
}

// ---------- Payments and accounts ----------

export async function recordPayment(actor: Authorized, coproprieteId: string, input: { ownerId: string; amountCents: number; method: CoproPaymentMethod; receivedOn: string; reference: string; note: string }): Promise<{ id: string }> {
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0 || input.amountCents > MAX_CENTS) throw new AppError(422, "INVALID_AMOUNT", "Montant invalide.");
  if (!(PAYMENT_METHODS as readonly string[]).includes(input.method)) throw new AppError(422, "INVALID_FIELD", "Mode de paiement invalide.");
  if (!isIsoDay(input.receivedOn) || input.receivedOn > todayIso()) throw new AppError(422, "INVALID_DATE", "Date de réception invalide (pas dans le futur).");
  const reference = text(input.reference, 0, 80, "Référence : 80 caractères au maximum.");
  const note = text(input.note, 0, 500, "Note : 500 caractères au maximum.");
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    await findCopro(organizationId, coproprieteId, tx);
    const o = await tx.coproOwner.findFirst({ where: { id: input.ownerId, coproprieteId, organizationId }, select: { id: true } });
    if (!o) throw new AppError(404, "NOT_FOUND", "Copropriétaire introuvable.");
    const p = await tx.coproPayment.create({ data: { organizationId, coproprieteId, ownerId: o.id, amountCents: input.amountCents, method: input.method, receivedOn: dayOf(input.receivedOn), reference, note, recordedById: actor.user.id }, select: { id: true } });
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.payment_recorded", "copro_payment", p.id, { ownerId: o.id, amountCents: input.amountCents, method: input.method, receivedOn: input.receivedOn });
    return p;
  });
}

/** A payment is never deleted: cancelled with a reason (typing error, cheque returned…), journaled. */
export async function cancelPayment(actor: Authorized, coproprieteId: string, paymentId: string, reasonInput: string) {
  const reason = text(reasonInput, 1, 500, "Indiquez la raison de l'annulation (500 caractères au plus).");
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    const p = await tx.coproPayment.findFirst({ where: { id: paymentId, coproprieteId, organizationId }, select: { id: true, cancelledAt: true, amountCents: true, ownerId: true } });
    if (!p) throw new AppError(404, "NOT_FOUND", "Paiement introuvable.");
    if (p.cancelledAt) throw new AppError(409, "ALREADY_CANCELLED", "Ce paiement est déjà annulé.");
    await tx.coproPayment.update({ where: { id: p.id }, data: { cancelledAt: new Date(), cancelledById: actor.user.id, cancelReason: reason } });
    await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.payment_cancelled", "copro_payment", p.id, { ownerId: p.ownerId, amountCents: p.amountCents, reasonLength: reason.length });
  });
}

export interface OwnerAccountView {
  ownerId: string;
  name: string;
  email: string | null;
  /** The language of the documents sent to this copropriétaire (lib/i18n/documents). */
  locale: DocLocale;
  council: boolean;
  hasAccount: boolean;
  lots: string[];
  account: AccountResult;
  lastReminder: { level: number; sentAt: Date } | null;
}

export interface CoproAccounts {
  owners: OwnerAccountView[];
  lots: { lotId: string; number: string; outstandingCents: number; overdueCents: number }[];
  /** Positive items already due (dueDate ≤ today), and what is left of them. */
  dueCalledCents: number;
  dueOutstandingCents: number;
  outstandingCents: number;
  overdueCents: number;
  advanceCents: number;
  collectionRateBps: number;
  ownersInArrears: number;
}

/** Every copropriétaire's account and every lot's balance of a copropriété, at `today`. */
export async function coproAccounts(organizationId: string, coproprieteId: string, today = todayIso()): Promise<CoproAccounts> {
  const [owners, items, payments, reminders, lots] = await Promise.all([
    db.coproOwner.findMany({ where: { coproprieteId, organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true, council: true, userId: true, locale: true, user: { select: { portalLocale: true } }, ownerships: { select: { lot: { select: { number: true } } } } } }),
    db.coproCallItem.findMany({ where: { organizationId, call: { coproprieteId } }, select: { id: true, ownerId: true, lotId: true, callId: true, amountCents: true, call: { select: { dueDate: true, issueDate: true } } } }),
    db.coproPayment.findMany({ where: { coproprieteId, organizationId }, select: { id: true, ownerId: true, amountCents: true, receivedOn: true, cancelledAt: true } }),
    db.coproReminder.findMany({ where: { coproprieteId, organizationId }, orderBy: { sentAt: "desc" }, select: { ownerId: true, level: true, sentAt: true } }),
    db.coproLot.findMany({ where: { coproprieteId, organizationId }, select: { id: true, number: true } }),
  ]);
  const lotBal = new Map(lots.map((l) => [l.id, { lotId: l.id, number: l.number, outstandingCents: 0, overdueCents: 0 }]));
  let dueCalled = 0;
  let dueOutstanding = 0;
  const views: OwnerAccountView[] = owners.map((o) => {
    const its = items.filter((i) => i.ownerId === o.id).map((i) => ({ id: i.id, lotId: i.lotId, callId: i.callId, amountCents: i.amountCents, dueDate: isoOf(i.call.dueDate), issueDate: isoOf(i.call.issueDate) }));
    const pays = payments.filter((p) => p.ownerId === o.id).map((p) => ({ id: p.id, amountCents: p.amountCents, receivedOn: isoOf(p.receivedOn), cancelled: !!p.cancelledAt }));
    const acc = ownerAccount(its, pays, today);
    for (const [lotId, b] of acc.byLot) {
      const l = lotBal.get(lotId);
      if (l) {
        l.outstandingCents += b.outstandingCents;
        l.overdueCents += b.overdueCents;
      }
    }
    for (const d of acc.debts) {
      if (d.dueDate <= today) {
        dueCalled += d.amountCents;
        dueOutstanding += d.outstandingCents;
      }
    }
    const last = reminders.find((r) => r.ownerId === o.id);
    return { ownerId: o.id, name: o.name, email: o.email, locale: docLocale(o.user?.portalLocale, o.locale), council: o.council, hasAccount: !!o.userId, lots: o.ownerships.map((x) => x.lot.number).sort(lotCollator.compare), account: acc, lastReminder: last ? { level: last.level, sentAt: last.sentAt } : null };
  });
  const lotList = [...lotBal.values()].sort((a, b) => lotCollator.compare(a.number, b.number));
  return {
    owners: views,
    lots: lotList,
    dueCalledCents: dueCalled,
    dueOutstandingCents: dueOutstanding,
    outstandingCents: views.reduce((s, v) => s + v.account.outstandingCents, 0),
    overdueCents: views.reduce((s, v) => s + v.account.overdueCents, 0),
    advanceCents: views.reduce((s, v) => s + v.account.advanceCents, 0),
    collectionRateBps: collectionRateBps(dueCalled, dueOutstanding),
    ownersInArrears: views.filter((v) => v.account.overdueCents > 0).length,
  };
}

export interface StatementLine {
  id: string;
  callId: string;
  callLabel: string;
  kind: CoproCallKind;
  lotNumber: string;
  issueDate: string;
  dueDate: string;
  amountCents: number;
  worksFundCents: number;
  paidCents: number;
  outstandingCents: number;
  state: "PAID" | "PARTIAL" | "UNPAID" | "CREDIT";
  overdue: boolean;
}

/** One copropriétaire's account statement: calls (with what each payment settled), payments, reminders. */
export async function ownerStatement(organizationId: string, coproprieteId: string, ownerId: string, today = todayIso()) {
  const owner = await db.coproOwner.findFirst({ where: { id: ownerId, coproprieteId, organizationId }, select: { id: true, name: true, email: true, phone: true, council: true } });
  if (!owner) throw new AppError(404, "NOT_FOUND", "Copropriétaire introuvable.");
  const [items, payments, reminders] = await Promise.all([
    db.coproCallItem.findMany({ where: { ownerId, organizationId }, select: { id: true, lotId: true, callId: true, amountCents: true, worksFundCents: true, lot: { select: { number: true } }, call: { select: { label: true, kind: true, dueDate: true, issueDate: true } } } }),
    db.coproPayment.findMany({ where: { ownerId, organizationId, coproprieteId }, orderBy: [{ receivedOn: "desc" }, { createdAt: "desc" }], select: { id: true, amountCents: true, method: true, receivedOn: true, reference: true, cancelledAt: true, cancelReason: true } }),
    db.coproReminder.findMany({ where: { ownerId, organizationId, coproprieteId }, orderBy: { sentAt: "desc" }, select: { id: true, level: true, amountDueCents: true, oldestDueDate: true, sentAt: true, delivered: true } }),
  ]);
  const acc = ownerAccount(
    items.map((i) => ({ id: i.id, lotId: i.lotId, callId: i.callId, amountCents: i.amountCents, dueDate: isoOf(i.call.dueDate), issueDate: isoOf(i.call.issueDate) })),
    payments.map((p) => ({ id: p.id, amountCents: p.amountCents, receivedOn: isoOf(p.receivedOn), cancelled: !!p.cancelledAt })),
    today,
  );
  const state = new Map(acc.debts.map((d) => [d.id, d]));
  const lines: StatementLine[] = items
    .map((i) => {
      const d = state.get(i.id);
      return {
        id: i.id,
        callId: i.callId,
        callLabel: i.call.label,
        kind: i.call.kind,
        lotNumber: i.lot.number,
        issueDate: isoOf(i.call.issueDate),
        dueDate: isoOf(i.call.dueDate),
        amountCents: i.amountCents,
        worksFundCents: i.worksFundCents,
        paidCents: d?.paidCents ?? 0,
        outstandingCents: d?.outstandingCents ?? 0,
        state: (i.amountCents < 0 ? "CREDIT" : d?.state ?? "PAID") as StatementLine["state"],
        overdue: d?.overdue ?? false,
      };
    })
    .sort((a, b) => (a.dueDate < b.dueDate ? 1 : a.dueDate > b.dueDate ? -1 : lotCollator.compare(a.lotNumber, b.lotNumber)));
  return { owner, lines, payments: payments.map((p) => ({ ...p, receivedOn: isoOf(p.receivedOn) })), reminders: reminders.map((r) => ({ ...r, oldestDueDate: isoOf(r.oldestDueDate) })), account: acc };
}

// ---------- Reminders ----------

/**
 * Sends the reminders due today in a copropriété (lib/syndic/reminders.ts): one row per copropriétaire and level,
 * e-mailed when they have an address (a letter PDF is available either way, Syndic → Encaissements), journaled.
 * `actor` null: the worker (automatic reminders, when the copropriété turned them on).
 */
export async function sendDueReminders(actor: Authorized | null, organizationId: string, coproprieteId: string, today = todayIso()): Promise<{ sent: number; delivered: number }> {
  const copro = await findCopro(organizationId, coproprieteId);
  const accounts = await coproAccounts(organizationId, coproprieteId, today);
  const previous = await db.coproReminder.findMany({ where: { coproprieteId, organizationId }, select: { ownerId: true, level: true, oldestDueDate: true } });
  let sent = 0;
  let delivered = 0;
  for (const o of accounts.owners) {
    const due = reminderDue(
      o.account.debts.map((d) => ({ dueDate: d.dueDate, outstandingCents: d.outstandingCents })),
      copro.reminderDelaysDays,
      previous.filter((p) => p.ownerId === o.ownerId).map((p) => ({ level: p.level, oldestDueDate: isoOf(p.oldestDueDate) })),
      today,
    );
    if (!due) continue;
    let ok = false;
    if (o.email) {
      const m = docMessages(docLocale(o.locale)).mail.syndic.reminder;
      const vars = { name: o.name, copro: copro.name, level: due.level, amount: formatStatementMad(due.amountDueCents), date: isoToFr(due.oldestDueDate) };
      const r = await notifier()
        .send({ kind: "syndic-reminder", to: { email: o.email, name: o.name }, subject: fill(m.subject, vars), text: fill(m.text, vars), channels: ["email"] })
        .catch(() => ({ delivered: false }));
      ok = r.delivered;
    }
    await db.$transaction(async (tx) => {
      const row = await tx.coproReminder.create({ data: { organizationId, coproprieteId, ownerId: o.ownerId, level: due.level, amountDueCents: due.amountDueCents, oldestDueDate: dayOf(due.oldestDueDate), delivered: ok, sentById: actor?.user.id ?? null }, select: { id: true } });
      await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.reminder_sent", "copro_reminder", row.id, { ownerId: o.ownerId, level: due.level, amountDueCents: due.amountDueCents, delivered: ok, automatic: !actor });
    });
    sent += 1;
    if (ok) delivered += 1;
  }
  return { sent, delivered };
}

/** The worker's daily job: reminders of every copropriété that turned the automatic reminders on (all organizations). */
export async function runSyndicReminders(today = todayIso()): Promise<{ coproprietes: number; sent: number }> {
  const copros = await db.copropriete.findMany({ where: { autoReminders: true }, select: { id: true, organizationId: true } });
  let sent = 0;
  for (const c of copros) sent += (await sendDueReminders(null, c.organizationId, c.id, today)).sent;
  return { coproprietes: copros.length, sent };
}

/** What a reminder letter (PDF) shows. */
export async function reminderLetter(organizationId: string, coproprieteId: string, reminderId: string) {
  const r = await db.coproReminder.findFirst({ where: { id: reminderId, coproprieteId, organizationId }, select: { id: true, level: true, amountDueCents: true, oldestDueDate: true, sentAt: true, ownerId: true, owner: { select: { name: true, locale: true, user: { select: { portalLocale: true } } } }, copropriete: { select: { name: true, address: true, city: true } } } });
  if (!r) return null;
  const st = await ownerStatement(organizationId, coproprieteId, r.ownerId, isoOf(r.sentAt));
  return { reminder: r, locale: docLocale(r.owner.user?.portalLocale, r.owner.locale), lines: st.lines.filter((l) => l.outstandingCents > 0 && l.overdue) };
}

// ---------- Supplier invoices ----------

export interface InvoiceInput {
  supplier: string;
  number: string;
  invoiceDate: string;
  amountCents: number;
  category: CoproExpenseCategory;
  budgetLineId: string | null;
  description: string;
}

export async function addInvoice(actor: Authorized, coproprieteId: string, input: InvoiceInput, file: Uint8Array | null): Promise<{ id: string }> {
  const supplier = text(input.supplier, 1, 160, "Fournisseur : 1 à 160 caractères.");
  const number = text(input.number, 0, 60, "Numéro de facture : 60 caractères au maximum.");
  const description = text(input.description, 0, 500, "Description : 500 caractères au maximum.");
  if (!isIsoDay(input.invoiceDate)) throw new AppError(422, "INVALID_DATE", "Date de facture invalide.");
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0 || input.amountCents > MAX_CENTS) throw new AppError(422, "INVALID_AMOUNT", "Montant invalide.");
  if (!(EXPENSE_CATEGORIES as readonly string[]).includes(input.category)) throw new AppError(422, "INVALID_FIELD", "Catégorie invalide.");
  const { organizationId } = actor;
  await findCopro(organizationId, coproprieteId);
  const stored = file && file.byteLength ? await putCoproFile(organizationId, coproprieteId, file) : null;
  try {
    return await db.$transaction(async (tx) => {
      if (input.budgetLineId && !(await tx.coproBudgetLine.count({ where: { id: input.budgetLineId, budget: { coproprieteId, organizationId } } }))) throw new AppError(404, "NOT_FOUND", "Ligne de budget introuvable.");
      const f = stored ? await tx.coproFile.create({ data: { organizationId, coproprieteId, kind: "INVOICE", title: `Facture ${supplier}${number ? ` ${number}` : ""}`.slice(0, 160), ...stored, uploadedById: actor.user.id }, select: { id: true } }) : null;
      const inv = await tx.coproInvoice.create({ data: { organizationId, coproprieteId, supplier, number, invoiceDate: dayOf(input.invoiceDate), amountCents: input.amountCents, category: input.category, budgetLineId: input.budgetLineId, description, fileId: f?.id ?? null, createdById: actor.user.id }, select: { id: true } });
      await syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.invoice_added", "copro_invoice", inv.id, { supplier, amountCents: input.amountCents, category: input.category, file: !!f });
      return inv;
    });
  } catch (e) {
    if (stored) await dropCoproFile(stored.fileKey);
    throw e;
  }
}

export async function markInvoicePaid(actor: Authorized, coproprieteId: string, invoiceId: string, paidOn: string, method: CoproPaymentMethod) {
  if (!isIsoDay(paidOn) || paidOn > todayIso()) throw new AppError(422, "INVALID_DATE", "Date de paiement invalide (pas dans le futur).");
  if (!(PAYMENT_METHODS as readonly string[]).includes(method)) throw new AppError(422, "INVALID_FIELD", "Mode de paiement invalide.");
  await db.$transaction(async (tx) => {
    const inv = await tx.coproInvoice.findFirst({ where: { id: invoiceId, coproprieteId, organizationId: actor.organizationId }, select: { id: true, paidOn: true } });
    if (!inv) throw new AppError(404, "NOT_FOUND", "Facture introuvable.");
    if (inv.paidOn) throw new AppError(409, "ALREADY_PAID", "Cette facture est déjà marquée payée.");
    await tx.coproInvoice.update({ where: { id: inv.id }, data: { paidOn: dayOf(paidOn), paidMethod: method } });
    await syndicAudit(tx, actor, actor.organizationId, coproprieteId, "syndic.invoice_paid", "copro_invoice", inv.id, { paidOn, method });
  });
}

/** An unpaid invoice of a year not closed can be removed (typing error); its file goes with it. */
export async function deleteInvoice(actor: Authorized, coproprieteId: string, invoiceId: string) {
  const key = await db.$transaction(async (tx) => {
    const inv = await tx.coproInvoice.findFirst({ where: { id: invoiceId, coproprieteId, organizationId: actor.organizationId }, select: { id: true, paidOn: true, invoiceDate: true, supplier: true, amountCents: true, file: { select: { id: true, fileKey: true } } } });
    if (!inv) throw new AppError(404, "NOT_FOUND", "Facture introuvable.");
    if (inv.paidOn) throw new AppError(409, "ALREADY_PAID", "Une facture payée ne se supprime plus.");
    const closed = await tx.coproBudget.count({ where: { coproprieteId, year: inv.invoiceDate.getUTCFullYear(), status: "CLOSED" } });
    if (closed) throw new AppError(409, "YEAR_CLOSED", "L'exercice de cette facture est clôturé.");
    await tx.coproInvoice.delete({ where: { id: inv.id } });
    if (inv.file) await tx.coproFile.delete({ where: { id: inv.file.id } });
    await syndicAudit(tx, actor, actor.organizationId, coproprieteId, "syndic.invoice_deleted", "copro_invoice", inv.id, { supplier: inv.supplier, amountCents: inv.amountCents });
    return inv.file?.fileKey ?? null;
  });
  if (key) await dropCoproFile(key);
}

export async function listInvoices(organizationId: string, coproprieteId: string, year?: number) {
  return db.coproInvoice.findMany({
    where: { coproprieteId, organizationId, ...(year && { invoiceDate: { gte: dayOf(`${year}-01-01`), lte: dayOf(`${year}-12-31`) } }) },
    orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }],
    select: { id: true, supplier: true, number: true, invoiceDate: true, amountCents: true, category: true, description: true, paidOn: true, paidMethod: true, fileId: true, budgetLine: { select: { id: true, label: true } } },
  });
}

// ---------- Budget vs actual ----------

export interface BudgetLineView {
  id: string;
  category: CoproExpenseCategory;
  label: string;
  keyId: string;
  keyName: string;
  amountCents: number;
  actualCents: number;
}

/** A year's budget with what was actually spent (invoices of the year: on their line, or by category when unlinked). */
export async function budgetView(organizationId: string, coproprieteId: string, year: number) {
  const budget = await db.coproBudget.findFirst({
    where: { coproprieteId, organizationId, year },
    select: { id: true, year: true, status: true, worksFundBps: true, adoptedAt: true, closedAt: true, lines: { orderBy: { createdAt: "asc" }, select: { id: true, category: true, label: true, keyId: true, amountCents: true, key: { select: { name: true } } } }, calls: { select: { id: true, kind: true, periodIndex: true, totalCents: true } } },
  });
  const invoices = await db.coproInvoice.findMany({ where: { coproprieteId, organizationId, invoiceDate: { gte: dayOf(`${year}-01-01`), lte: dayOf(`${year}-12-31`) } }, select: { amountCents: true, category: true, budgetLineId: true } });
  const lines: BudgetLineView[] = (budget?.lines ?? []).map((l) => ({ id: l.id, category: l.category, label: l.label, keyId: l.keyId, keyName: l.key.name, amountCents: l.amountCents, actualCents: invoices.filter((i) => i.budgetLineId === l.id).reduce((s, i) => s + i.amountCents, 0) }));
  const byCategory = new Map<CoproExpenseCategory, { budgetCents: number; actualCents: number }>();
  for (const l of lines) {
    const c = byCategory.get(l.category) ?? { budgetCents: 0, actualCents: 0 };
    c.budgetCents += l.amountCents;
    byCategory.set(l.category, c);
  }
  for (const i of invoices) {
    const c = byCategory.get(i.category) ?? { budgetCents: 0, actualCents: 0 };
    c.actualCents += i.amountCents;
    byCategory.set(i.category, c);
  }
  const budgetCents = lines.reduce((s, l) => s + l.amountCents, 0);
  const actualCents = invoices.reduce((s, i) => s + i.amountCents, 0);
  return {
    budget,
    lines,
    categories: EXPENSE_CATEGORIES.filter((c) => byCategory.has(c)).map((c) => ({ category: c, ...byCategory.get(c)! })),
    budgetCents,
    actualCents,
    unlinkedCents: invoices.filter((i) => !i.budgetLineId).reduce((s, i) => s + i.amountCents, 0),
    issuedPeriods: (budget?.calls ?? []).filter((c) => c.kind === "PROVISIONAL").map((c) => c.periodIndex!).sort((a, b) => a - b),
    regularised: (budget?.calls ?? []).some((c) => c.kind === "REGULARISATION"),
  };
}

export async function budgetYears(organizationId: string, coproprieteId: string): Promise<number[]> {
  return (await db.coproBudget.findMany({ where: { coproprieteId, organizationId }, select: { year: true }, orderBy: { year: "desc" } })).map((b) => b.year);
}

// ---------- Accounting export ----------

/**
 * The copropriété's accounts of fiscal year `year`, for the CSV export (lib/syndic/export.ts): the calls of the year's
 * budget (provisions, its regularisation — whenever issued) and the exceptional calls issued in the year, line by line
 * (lot, owner, key); the payments received in the year (cancelled ones marked); the supplier invoices dated in the
 * year, with their category and key. Only copro_* rows: nothing of the organization's own journal. Audited.
 */
export async function exportCoproAccounts(actor: Authorized, coproprieteId: string, year: number): Promise<{ coproName: string; rows: CoproExportRow[] }> {
  if (!Number.isSafeInteger(year) || year < 2000 || year > 2200) throw new AppError(422, "INVALID_FIELD", "Année invalide.");
  const { organizationId } = actor;
  const copro = await findCopro(organizationId, coproprieteId);
  const from = dayOf(`${year}-01-01`);
  const to = dayOf(`${year}-12-31`);
  const [keys, calls, payments, invoices] = await Promise.all([
    db.coproKey.findMany({ where: { coproprieteId, organizationId }, select: { id: true, name: true, kind: true } }),
    db.coproCall.findMany({
      where: { coproprieteId, organizationId, OR: [{ budget: { year } }, { budgetId: null, issueDate: { gte: from, lte: to } }] },
      select: { id: true, kind: true, label: true, issueDate: true, items: { select: { id: true, amountCents: true, worksFundCents: true, detail: true, lot: { select: { number: true } }, owner: { select: { name: true } } } } },
    }),
    db.coproPayment.findMany({ where: { coproprieteId, organizationId, receivedOn: { gte: from, lte: to } }, select: { id: true, amountCents: true, method: true, receivedOn: true, reference: true, note: true, cancelledAt: true, owner: { select: { name: true } } } }),
    db.coproInvoice.findMany({ where: { coproprieteId, organizationId, invoiceDate: { gte: from, lte: to } }, select: { id: true, supplier: true, number: true, invoiceDate: true, amountCents: true, category: true, description: true, paidOn: true, budgetLine: { select: { keyId: true, label: true } } } }),
  ]);
  const keyName = new Map(keys.map((k) => [k.id, k.name]));
  const general = keys.find((k) => k.kind === "GENERAL")?.name ?? "";
  const rows: CoproExportRow[] = [];
  for (const c of calls) {
    for (const i of c.items) {
      for (const l of callItemLines({ amountCents: i.amountCents, worksFundCents: i.worksFundCents, detail: (i.detail ?? {}) as Record<string, number> }, (id) => keyName.get(id) ?? id)) {
        rows.push({ journal: "CALL", date: isoOf(c.issueDate), kind: c.kind, label: c.label, category: "", keyName: l.keyName, lotNumber: i.lot.number, ownerName: i.owner.name, supplier: "", reference: "", amountCents: l.amountCents, cancelledOn: "", paidOn: "", id: `${i.id}:${l.keyName}` });
      }
    }
  }
  for (const p of payments) {
    rows.push({ journal: "PAYMENT", date: isoOf(p.receivedOn), kind: p.method, label: p.note, category: "", keyName: "", lotNumber: "", ownerName: p.owner.name, supplier: "", reference: p.reference, amountCents: p.amountCents, cancelledOn: p.cancelledAt ? todayIso(p.cancelledAt.getTime()) : "", paidOn: "", id: p.id });
  }
  for (const i of invoices) {
    rows.push({ journal: "INVOICE", date: isoOf(i.invoiceDate), kind: "INVOICE", label: i.description || i.budgetLine?.label || "", category: i.category, keyName: i.budgetLine ? (keyName.get(i.budgetLine.keyId) ?? "") : general, lotNumber: "", ownerName: "", supplier: i.supplier, reference: i.number, amountCents: i.amountCents, cancelledOn: "", paidOn: i.paidOn ? isoOf(i.paidOn) : "", id: i.id });
  }
  await db.$transaction((tx) => syndicAudit(tx, actor, organizationId, coproprieteId, "syndic.accounts_exported", "copropriete", coproprieteId, { year, rows: rows.length }));
  return { coproName: copro.name, rows };
}
