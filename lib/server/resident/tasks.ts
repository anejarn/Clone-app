import "server-only";
import { randomBytes } from "node:crypto";
import { syncResidentFinance } from "@/lib/finance/post";
import type { Prisma } from "@/lib/generated/prisma/client";
import { typedWindow } from "@/lib/operations/schedule";
import { itemsData } from "@/lib/operations/sync";
import { DEFAULT_RESIDENT_CHECKLISTS, readChecklist } from "@/lib/resident/offers";
import type { ResidentServiceKind } from "@/lib/generated/prisma/enums";
import { AppError } from "../errors";
import { settleOnStatement } from "./billing";
import { dayOf, RESIDENT_TZ, residentAudit } from "./common";

/**
 * The field side of a resident's service (V2-6): an operations task (tasks.residentRequestId, type OTHER with a title)
 * at the resident's apartment, with the offer's check-list and the usual photos — done in Mes tâches / Ma journée like
 * any task. When it is finished (lib/server/operations/tasks.ts completeLocked), the request is DONE in the same
 * transaction, posted to the journal, and the resident told afterwards (notifyResidentDone).
 */

/** A request id made here (its photos are stored under it before the row exists). */
export const newRequestId = () => `rr${randomBytes(12).toString("hex")}`;

const KIND_TITLE: Record<ResidentServiceKind, string> = { MAINTENANCE: "Maintenance", GAS: "Livraison de gaz", CLEANING: "Ménage à domicile", MONITORING: "Visite de suivi" };

/** Creates the task of a request (unassigned unless assigneeId), or moves / reassigns / reopens the existing one. */
export async function upsertResidentTask(
  tx: Prisma.TransactionClient,
  organizationId: string,
  r: { id: string; kind: ResidentServiceKind; title: string; offerChecklist: unknown },
  when: { day: string; start: number; end: number },
  assigneeId: string | null | undefined,
  notes?: string,
): Promise<{ id: string }> {
  const w = typedWindow(dayOf(when.day), when.start, when.end, RESIDENT_TZ);
  if (!w) throw new AppError(422, "INVALID_TIME", "L'heure de fin doit être après l'heure de début.");
  if (assigneeId) {
    const ok = await tx.user.count({ where: { id: assigneeId, organizationId, role: { in: ["ADMIN", "AGENT"] }, deactivatedAt: null } });
    if (!ok) throw new AppError(422, "INVALID_ASSIGNEE", "Choisissez un membre actif de l'équipe (associé ou agent).");
  }
  const existing = await tx.task.findFirst({ where: { residentRequestId: r.id, organizationId }, select: { id: true, status: true } });
  if (existing) {
    if (existing.status === "DONE") throw new AppError(409, "TASK_STATE", "Cette intervention est déjà faite.");
    await tx.task.update({
      where: { id: existing.id },
      data: {
        scheduledDate: dayOf(when.day),
        ...w,
        ...(assigneeId !== undefined && { assigneeId }),
        ...(existing.status === "CANCELLED" && { status: "TODO", cancelledAt: null, startedAt: null }),
        ...(notes !== undefined && { notes: notes || null }),
      },
    });
    return existing;
  }
  const title = `${KIND_TITLE[r.kind]} : ${r.title}`.slice(0, 120);
  const task = await tx.task.create({
    data: { organizationId, residentRequestId: r.id, type: "OTHER", title, notes: notes?.slice(0, 2000) || null, assigneeId: assigneeId ?? null, scheduledDate: dayOf(when.day), ...w },
    select: { id: true },
  });
  const items = readChecklist(r.offerChecklist);
  await tx.taskChecklistItem.createMany({ data: itemsData(organizationId, task.id, items.length ? items : DEFAULT_RESIDENT_CHECKLISTS[r.kind]) });
  return task;
}

/** Cancels the request's task if it is not done (the request was cancelled, or given to a partner). */
export async function cancelResidentTask(tx: Prisma.TransactionClient, organizationId: string, requestId: string): Promise<void> {
  await tx.task.updateMany({ where: { residentRequestId: requestId, organizationId, status: { in: ["TODO", "IN_PROGRESS"] } }, data: { status: "CANCELLED", cancelledAt: new Date() } });
}

/**
 * The agent finished the task of a resident's request (inside the task's transaction): the request is DONE, the agent's
 * remarks become its report's observations, and it is posted to the organization's journal. A request no longer
 * scheduled (cancelled meanwhile, given to a partner) is left as it is.
 */
export async function residentTaskDone(tx: Prisma.TransactionClient, organizationId: string, actorId: string, taskId: string, requestId: string): Promise<void> {
  const rows = await tx.$queryRaw<{ id: string; status: string; partnerId: string | null }[]>`
    SELECT "id", "status"::text AS "status", "partnerId" FROM "resident_requests" WHERE "id" = ${requestId} AND "organizationId" = ${organizationId} FOR UPDATE`;
  const r = rows[0];
  if (!r || r.status !== "SCHEDULED" || r.partnerId) return;
  const task = await tx.task.findUniqueOrThrow({ where: { id: taskId }, select: { fieldNotes: true } });
  await tx.residentRequest.update({ where: { id: r.id }, data: { status: "DONE", doneAt: new Date(), ...(task.fieldNotes && { workNote: task.fieldNotes.slice(0, 4000) }) } });
  await syncResidentFinance(tx, r.id, actorId);
  // An owner's request deducted from the statement: its rebilled expense (the owner is told after the commit, with the
  // « done » e-mail: notify.ts notifyResidentTaskDone).
  await settleOnStatement(tx, organizationId, actorId, r.id);
  await residentAudit(tx, organizationId, actorId, "resident.done", "resident_request", r.id, { via: "task", taskId });
}
