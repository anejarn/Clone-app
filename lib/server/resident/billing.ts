import "server-only";
import { randomBytes } from "node:crypto";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { ExpenseCategory, ResidentServiceKind } from "@/lib/generated/prisma/enums";
import { residentReference } from "@/lib/resident/status";
import { recordAudit } from "../audit";
import { notifyExpenseApproval, validateExpenseTx, type ExpenseApprovalPending } from "../finance/expenses";
import { isoOf, todayIso } from "./common";

/**
 * Settling an owner's service on their statement (V2 completion). A request of the owner of a managed home is billed
 * to that owner; an associé chooses per request (requests.ts setBilling) between DIRECT (paid like a resident's) and
 * OWNER_STATEMENT: once the job is DONE, its sale price becomes a **rebilled expense** of the home (expenses: paid by
 * the organization, rebilled to the owner — the existing mechanics of Finances → Dépenses, lib/finance/ledger.ts
 * EXPENSE_REBILLED), validated at once or, above the owner's approval threshold (their own, else the organization's
 * default: lib/quality/approval.ts), sent for the owner's approval in their portal (Mandat) like any other expense. A
 * validated expense is deducted from the owner's net of its month and printed on the next statement.
 *
 * The journal keeps the two facts apart: the service's margin and cost are posted under RESIDENT_SERVICE (the
 * organization's revenue, for no owner: lib/finance/post.ts syncResidentFinance), and the rebilled expense only moves
 * the sale price from what is due to the owner (EXPENSE_REBILLED: no effect on the organization's result). Whether the
 * accountant wants another presentation is a question for them (docs/architecture.md).
 */

const CATEGORY: Record<ResidentServiceKind, ExpenseCategory> = { MAINTENANCE: "REPAIR", GAS: "SUPPLIES", CLEANING: "CLEANING", MONITORING: "OTHER" };

export type ApprovalNotice = Pick<ExpenseApprovalPending, "ownerId" | "description" | "amountCents">;

/**
 * Inside the transaction that marks the request DONE (or that chooses OWNER_STATEMENT for a request already done):
 * creates the rebilled expense of the request and validates it, or asks the owner's approval. Nothing when the request
 * is not an owner's, not on the statement, not done, free, or already has its expense. Returns what to tell the owner
 * after the commit when their approval is asked.
 */
export async function settleOnStatement(tx: Prisma.TransactionClient, organizationId: string, actorId: string, requestId: string): Promise<ApprovalNotice | null> {
  const r = await tx.residentRequest.findFirst({ where: { id: requestId, organizationId }, select: { id: true, kind: true, status: true, billing: true, listingId: true, expenseId: true, paidAt: true, title: true, serviceDate: true, saleTotalCents: true, organization: { select: { name: true } } } });
  if (!r || r.billing !== "OWNER_STATEMENT" || !r.listingId || r.status !== "DONE" || r.expenseId || r.paidAt || !r.saleTotalCents) return null;
  const id = `exp_${randomBytes(12).toString("hex")}`;
  const description = `Service ${residentReference(r.id)} : ${r.title}`.slice(0, 200);
  const date = r.serviceDate ? isoOf(r.serviceDate) : todayIso();
  await tx.expense.create({
    data: { id, organizationId, listingId: r.listingId, date: new Date(`${date}T00:00:00Z`), category: CATEGORY[r.kind], description, supplier: r.organization.name.slice(0, 120), amountCents: r.saleTotalCents, paidBy: "SIGMA", rebillToOwner: true, createdById: actorId },
  });
  await tx.residentRequest.update({ where: { id: r.id }, data: { expenseId: id } });
  await recordAudit(tx, { organizationId, actorId, action: "expense.created", targetType: "expense", targetId: id, details: { listingId: r.listingId, date, category: CATEGORY[r.kind], amountCents: r.saleTotalCents, paidBy: "SIGMA", rebillToOwner: true, residentRequestId: r.id, receipt: false } });
  const v = await validateExpenseTx(tx, { organizationId, user: { id: actorId } }, id);
  return v.pendingApproval ? { ownerId: v.ownerId, description: v.description, amountCents: v.amountCents } : null;
}

/** After the commit: the owner is told that the expense waits for their approval (nothing when none was asked). */
export async function notifyApprovalRequested(organizationId: string, notice: ApprovalNotice | null): Promise<void> {
  if (notice) await notifyExpenseApproval(organizationId, notice);
}
