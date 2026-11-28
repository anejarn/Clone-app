import "server-only";
import { isoDay } from "@/lib/admin/calendar";
import { todayInTimeZone } from "@/lib/dates";
import type { EquipmentKind } from "@/lib/generated/prisma/enums";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { notifier } from "@/lib/notifications";
import { EQUIPMENT_LABEL } from "@/lib/quality/labels";
import { maintenanceDue, nextMaintenanceDate, skippedMaintenanceDate } from "@/lib/quality/operations";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { createSystemTask } from "../operations/tasks";

/**
 * Preventive maintenance (Lot 11): a calendar per equipment of each home (air conditioning, water heater, pool…),
 * every intervalDays. The worker's daily job (runPreventiveMaintenance) creates the task leadDays before the due date
 * and tells the associés (reminder); when the task is done the plan moves to done day + interval; when it is cancelled
 * that occurrence is skipped. Plans are managed by the associés (audited).
 */

export const EQUIPMENTS: readonly EquipmentKind[] = ["AIR_CONDITIONING", "WATER_HEATER", "POOL", "BOILER", "GARDEN", "APPLIANCE", "OTHER"];

export interface PlanView {
  id: string;
  listingId: string;
  listingTitle: string;
  equipment: EquipmentKind;
  label: string;
  intervalDays: number;
  leadDays: number;
  nextDueOn: string;
  lastDoneOn: string | null;
  openTaskId: string | null;
  active: boolean;
  notes: string;
}

export async function listPlans(organizationId: string, opts: { listingId?: string; dueBefore?: Date } = {}): Promise<PlanView[]> {
  const rows = await db.maintenancePlan.findMany({
    where: { organizationId, ...(opts.listingId && { listingId: opts.listingId }), ...(opts.dueBefore && { active: true, nextDueOn: { lte: opts.dueBefore } }) },
    select: { id: true, listingId: true, equipment: true, label: true, intervalDays: true, leadDays: true, nextDueOn: true, lastDoneOn: true, openTaskId: true, active: true, notes: true, listing: { select: { title: true } } },
    orderBy: [{ nextDueOn: "asc" }, { id: "asc" }],
  });
  return rows.map((p) => ({ ...p, listingTitle: p.listing.title, nextDueOn: isoDay(p.nextDueOn), lastDoneOn: p.lastDoneOn ? isoDay(p.lastDoneOn) : null }));
}

export interface PlanInput {
  equipment: EquipmentKind;
  label: string;
  intervalDays: number;
  leadDays: number;
  /** yyyy-MM-dd. */
  nextDueOn: string;
  notes: string;
  active: boolean;
}

function clean(p: PlanInput) {
  const label = p.label.trim();
  if (!EQUIPMENTS.includes(p.equipment)) throw new AppError(422, "INVALID_EQUIPMENT", "Équipement invalide.");
  if (label.length < 2 || label.length > 120) throw new AppError(422, "INVALID_LABEL", "Intitulé : 2 à 120 caractères.");
  if (!Number.isInteger(p.intervalDays) || p.intervalDays < 1 || p.intervalDays > 3660) throw new AppError(422, "INVALID_INTERVAL", "Fréquence : 1 à 3 660 jours.");
  if (!Number.isInteger(p.leadDays) || p.leadDays < 0 || p.leadDays > 90) throw new AppError(422, "INVALID_LEAD", "Rappel : 0 à 90 jours avant.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.nextDueOn) || Number.isNaN(Date.parse(p.nextDueOn))) throw new AppError(422, "INVALID_DATE", "Date de la prochaine intervention invalide.");
  return { equipment: p.equipment, label, intervalDays: p.intervalDays, leadDays: p.leadDays, nextDueOn: new Date(`${p.nextDueOn}T00:00:00Z`), notes: p.notes.trim().slice(0, 1000), active: p.active };
}

export async function addPlan(actor: Authorized, listingId: string, input: PlanInput): Promise<{ id: string }> {
  const { organizationId } = actor;
  const data = clean(input);
  return db.$transaction(async (tx) => {
    const l = await tx.listing.findFirst({ where: { id: listingId, organizationId, category: "HOME" }, select: { id: true } });
    if (!l) throw new AppError(404, "NOT_FOUND", "Bien introuvable.");
    const p = await tx.maintenancePlan.create({ data: { organizationId, listingId, ...data }, select: { id: true } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "maintenance_plan.created", targetType: "maintenance_plan", targetId: p.id, details: { listingId, equipment: data.equipment, intervalDays: data.intervalDays, nextDueOn: input.nextDueOn } });
    return p;
  });
}

export async function updatePlan(actor: Authorized, id: string, input: PlanInput): Promise<void> {
  const { organizationId } = actor;
  const data = clean(input);
  await db.$transaction(async (tx) => {
    const p = await tx.maintenancePlan.findFirst({ where: { id, organizationId }, select: { id: true } });
    if (!p) throw new AppError(404, "NOT_FOUND", "Plan introuvable.");
    await tx.maintenancePlan.update({ where: { id }, data });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "maintenance_plan.updated", targetType: "maintenance_plan", targetId: id, details: { equipment: data.equipment, intervalDays: data.intervalDays, nextDueOn: input.nextDueOn, active: data.active } });
  });
}

export async function deletePlan(actor: Authorized, id: string): Promise<void> {
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    const p = await tx.maintenancePlan.findFirst({ where: { id, organizationId }, select: { id: true, listingId: true, label: true } });
    if (!p) throw new AppError(404, "NOT_FOUND", "Plan introuvable.");
    await tx.maintenancePlan.delete({ where: { id } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "maintenance_plan.deleted", targetType: "maintenance_plan", targetId: id, details: { listingId: p.listingId, label: p.label } });
  });
}

/**
 * The worker's daily job: moves the plans whose task is finished, then creates the tasks that are due and tells the
 * associés of each organization (one message listing them). Idempotent: a plan with an open task gets no second one.
 */
export async function runPreventiveMaintenance(today: Date = todayInTimeZone(MARRAKECH_TIMEZONE)): Promise<{ advanced: number; created: number }> {
  const day = isoDay(today);
  let advanced = 0;
  let created = 0;
  // 1. Plans whose task ended.
  const open = await db.maintenancePlan.findMany({ where: { openTaskId: { not: null } }, select: { id: true, organizationId: true, openTaskId: true, intervalDays: true, nextDueOn: true } });
  for (const p of open) {
    const t = await db.task.findFirst({ where: { id: p.openTaskId!, organizationId: p.organizationId }, select: { status: true, completedAt: true } });
    if (t && t.status !== "DONE" && t.status !== "CANCELLED") continue;
    const done = t?.status === "DONE" && t.completedAt ? isoDay(todayInTimeZone(MARRAKECH_TIMEZONE, t.completedAt.getTime())) : null;
    const next = done ? nextMaintenanceDate(done, p.intervalDays) : skippedMaintenanceDate(isoDay(p.nextDueOn), p.intervalDays, day);
    await db.$transaction(async (tx) => {
      await tx.maintenancePlan.update({ where: { id: p.id }, data: { openTaskId: null, nextDueOn: new Date(`${next}T00:00:00Z`), ...(done && { lastDoneOn: new Date(`${done}T00:00:00Z`) }) } });
      await recordAudit(tx, { organizationId: p.organizationId, actorId: null, action: "maintenance_plan.advanced", targetType: "maintenance_plan", targetId: p.id, details: { doneOn: done, skipped: !done, nextDueOn: next } });
    });
    advanced++;
  }
  // 2. Plans now due.
  const candidates = await db.maintenancePlan.findMany({ where: { active: true, openTaskId: null }, select: { id: true, organizationId: true, listingId: true, equipment: true, label: true, leadDays: true, nextDueOn: true, notes: true, active: true, openTaskId: true, listing: { select: { title: true } } } });
  const byOrg = new Map<string, string[]>();
  for (const p of candidates) {
    if (!maintenanceDue({ nextDueOn: isoDay(p.nextDueOn), leadDays: p.leadDays, active: p.active, openTaskId: p.openTaskId }, day)) continue;
    await db.$transaction(async (tx) => {
      const cur = await tx.maintenancePlan.updateMany({ where: { id: p.id, openTaskId: null }, data: { openTaskId: "pending" } });
      if (cur.count !== 1) return;
      const t = await createSystemTask(tx, p.organizationId, { listingId: p.listingId, title: `Maintenance : ${p.label}`, day: p.nextDueOn, notes: [`${EQUIPMENT_LABEL[p.equipment]}, maintenance préventive prévue le ${isoDay(p.nextDueOn).split("-").reverse().join("/")}.`, p.notes].filter(Boolean).join("\n"), via: "maintenance" });
      await tx.maintenancePlan.update({ where: { id: p.id }, data: { openTaskId: t.id } });
      await recordAudit(tx, { organizationId: p.organizationId, actorId: null, action: "maintenance_plan.task_created", targetType: "maintenance_plan", targetId: p.id, details: { taskId: t.id, dueOn: isoDay(p.nextDueOn) } });
      byOrg.set(p.organizationId, [...(byOrg.get(p.organizationId) ?? []), `- ${p.listing.title} : ${p.label} (${isoDay(p.nextDueOn).split("-").reverse().join("/")})`]);
    });
    created++;
  }
  for (const [organizationId, lines] of byOrg) {
    const to = await db.user.findMany({ where: { organizationId, role: "ADMIN", deactivatedAt: null }, select: { name: true, email: true, phone: true } });
    for (const u of to) {
      try {
        await notifier().send({ kind: "maintenance_due", to: u, subject: `Sigma : maintenance préventive (${lines.length})`, text: `Tâches de maintenance créées dans Opérations :\n${lines.join("\n")}`, channels: ["email"] });
      } catch (e) {
        console.error(`maintenance notification failed: ${(e as Error).message}`);
      }
    }
  }
  return { advanced, created };
}
