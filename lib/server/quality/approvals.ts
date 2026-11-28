import "server-only";
import { isoDay } from "@/lib/admin/calendar";
import { notifier } from "@/lib/notifications";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { validateLockedExpense } from "../finance/expenses";

/**
 * The owner's approval of the expenses above their threshold (Lot 11, lib/quality/approval.ts). An associé's
 * « Valider » on such a draft sends it to the owner (lib/server/finance/expenses.ts validateExpense: PENDING); the owner
 * approves it from the portal — it is then validated at once (posted to the journal, frozen) — or refuses it (it stays
 * a draft: the associé changes it, which asks again, or deletes it). Both audited. An owner sees only the expenses of
 * their own homes; anything else is « introuvable ».
 */

export interface PendingApproval {
  id: string;
  listingTitle: string;
  date: string;
  description: string;
  supplier: string;
  amountCents: number;
  hasReceipt: boolean;
  requestedAt: string;
}

export async function pendingApprovals(organizationId: string, ownerId?: string): Promise<PendingApproval[]> {
  const rows = await db.expense.findMany({
    where: { organizationId, status: "DRAFT", approvalStatus: "PENDING", ...(ownerId && { listing: { ownerId } }) },
    select: { id: true, date: true, description: true, supplier: true, amountCents: true, receiptKey: true, approvalRequestedAt: true, listing: { select: { title: true } } },
    orderBy: [{ approvalRequestedAt: "asc" }, { id: "asc" }],
  });
  return rows.map((e) => ({ id: e.id, listingTitle: e.listing.title, date: isoDay(e.date), description: e.description, supplier: e.supplier, amountCents: e.amountCents, hasReceipt: !!e.receiptKey, requestedAt: e.approvalRequestedAt!.toISOString() }));
}

export async function decideExpenseApproval(actor: Authorized, expenseId: string, approve: boolean, note = ""): Promise<{ status: "APPROVED" | "REFUSED"; period?: string }> {
  if (actor.user.role !== "OWNER") throw new AppError(403, "FORBIDDEN", "Accès refusé.");
  const { organizationId } = actor;
  const why = note.trim().slice(0, 500);
  const r = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM "expenses" WHERE "id" = ${expenseId} AND "organizationId" = ${organizationId} FOR UPDATE`;
    const e = await tx.expense.findFirst({ where: { id: expenseId, organizationId, listing: { ownerId: actor.user.id } }, select: { id: true, status: true, approvalStatus: true, amountCents: true } });
    if (!e) throw new AppError(404, "NOT_FOUND", "Dépense introuvable.");
    if (e.status !== "DRAFT" || e.approvalStatus !== "PENDING") throw new AppError(409, "NOT_PENDING", "Cette dépense n'attend plus votre validation.");
    await tx.expense.update({ where: { id: e.id }, data: { approvalStatus: approve ? "APPROVED" : "REFUSED", approvalDecidedAt: new Date(), approvalDecidedById: actor.user.id, approvalNote: why || null } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: approve ? "expense.approved" : "expense.refused", targetType: "expense", targetId: e.id, details: { amountCents: e.amountCents, noteLength: why.length } });
    if (!approve) return { status: "REFUSED" as const };
    const { period } = await validateLockedExpense(tx, actor, e.id);
    return { status: "APPROVED" as const, period };
  });
  // The associés are told of the owner's decision (no provider chosen yet: the default notifier sends nothing).
  for (const u of await db.user.findMany({ where: { organizationId, role: "ADMIN", deactivatedAt: null }, select: { name: true, email: true, phone: true } })) {
    try {
      await notifier().send({ kind: "expense_decision", to: u, subject: `Sigma : dépense ${approve ? "validée" : "refusée"} par ${actor.user.name}`, text: `${actor.user.name} a ${approve ? "validé" : "refusé"} une dépense en attente (Finances → Dépenses).${why ? ` Commentaire : ${why}` : ""}`, channels: ["email"] });
    } catch (err) {
      console.error(`decision notification failed: ${(err as Error).message}`);
    }
  }
  return r;
}
