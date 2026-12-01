import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";
import { addDaysIso, nextVisitDay } from "@/lib/resident/plan";
import { pickText } from "@/lib/resident/offers";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { membership, type CoownerViewer } from "../syndic/coowner";
import { dayOf, isoOf, lotText, residentAudit, residentSettings, text, todayIso } from "./common";
import { notifyResident } from "./notify";
import { newRequestId, upsertResidentTask } from "./tasks";

/**
 * Remote monitoring (« suivi à distance », V2-6): a plan per apartment, subscribed by the resident from the portal or
 * set up by an associé, with the offer's visits per month and price per visit (copied: a later catalogue change does
 * not alter a running plan). Each visit is a request MONITORING, SCHEDULED with its task (the offer's check-list with
 * photos); when the agent finishes it, the visit report (PDF and portal page) is e-mailed to the resident. The worker's
 * daily job `resident-visits` creates the visits due within a week (lib/resident/plan.ts).
 */

const planNotFound = () => new AppError(404, "NOT_FOUND", "Suivi introuvable.");

async function createPlan(organizationId: string, actorId: string, input: { coproprieteId: string; lotId: string; coproOwnerId: string; offerId: string; notes: string; startsOn: string }, byResident: boolean) {
  const notes = text(input.notes, 0, 2000, "Consignes : 2000 caractères au maximum.");
  const offer = await db.residentOffer.findFirst({ where: { id: input.offerId, organizationId, kind: "MONITORING", active: true }, select: { id: true, priceCents: true, costCents: true, visitsPerMonth: true } });
  if (!offer) throw new AppError(422, "INVALID_OFFER", "Choisissez une formule de suivi.");
  const plan = await db.$transaction(async (tx) => {
    // One active plan per apartment.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('sigma.resident.plan'), hashtext(${input.lotId}))`;
    if (await tx.residentPlan.count({ where: { organizationId, lotId: input.lotId, endedOn: null } })) throw new AppError(409, "ALREADY_PLAN", "Cet appartement a déjà un suivi actif.");
    const p = await tx.residentPlan.create({
      data: { organizationId, coproprieteId: input.coproprieteId, lotId: input.lotId, coproOwnerId: input.coproOwnerId, offerId: offer.id, visitsPerMonth: offer.visitsPerMonth!, visitPriceCents: offer.priceCents!, visitCostCents: offer.costCents, startsOn: dayOf(input.startsOn), notes, createdById: actorId },
      select: { id: true },
    });
    await residentAudit(tx, organizationId, actorId, "resident.plan_created", "resident_plan", p.id, { coproprieteId: input.coproprieteId, lotId: input.lotId, visitsPerMonth: offer.visitsPerMonth, byResident });
    return p;
  });
  await scheduleDueVisits(organizationId, todayIso(), plan.id);
  return plan;
}

/** The resident subscribes one of their apartments; the first visit is planned at once (today or the first slot). */
export async function subscribePlan(actor: Authorized, viewer: CoownerViewer, coproprieteId: string, input: { lotId: string; offerId: string; notes: string }) {
  const m = await membership(viewer, coproprieteId);
  const owns = await db.coproOwnership.count({ where: { lotId: input.lotId, ownerId: m.ownerId, lot: { coproprieteId, organizationId: viewer.organizationId } } });
  if (!owns) throw new AppError(422, "INVALID_LOT", "Choisissez un de vos appartements.");
  return createPlan(viewer.organizationId, actor.user.id, { coproprieteId, lotId: input.lotId, coproOwnerId: m.ownerId, offerId: input.offerId, notes: input.notes, startsOn: addDaysIso(todayIso(), 1) }, true);
}

/** An associé sets up a plan for a resident's apartment (a copropriétaire who owns the lot). */
export async function createPlanAsStaff(actor: Authorized, input: { coproOwnerId: string; lotId: string; offerId: string; notes: string; startsOn: string }) {
  const owner = await db.coproOwner.findFirst({ where: { id: input.coproOwnerId, organizationId: actor.organizationId }, select: { id: true, coproprieteId: true } });
  if (!owner) throw new AppError(404, "NOT_FOUND", "Copropriétaire introuvable.");
  const owns = await db.coproOwnership.count({ where: { lotId: input.lotId, ownerId: owner.id } });
  if (!owns) throw new AppError(422, "INVALID_LOT", "Ce copropriétaire ne possède pas ce lot.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startsOn) || input.startsOn < todayIso()) throw new AppError(422, "INVALID_DAY", "Début : aujourd'hui ou plus tard.");
  return createPlan(actor.organizationId, actor.user.id, { ...input, coproprieteId: owner.coproprieteId }, false);
}

async function endPlan(organizationId: string, actorId: string, planId: string, scope: Prisma.ResidentPlanWhereInput, byResident: boolean) {
  await db.$transaction(async (tx) => {
    const p = await tx.residentPlan.findFirst({ where: { id: planId, organizationId, endedOn: null, ...scope }, select: { id: true, startsOn: true } });
    if (!p) throw planNotFound();
    const now = new Date();
    // A plan stopped before its first day ends on that day (resident_plans_check: never before it starts).
    const today = todayIso();
    await tx.residentPlan.update({ where: { id: p.id }, data: { endedOn: dayOf(today > isoOf(p.startsOn) ? today : isoOf(p.startsOn)) } });
    // Visits not started yet are cancelled with their tasks.
    const open = await tx.residentRequest.findMany({ where: { planId: p.id, organizationId, status: "SCHEDULED", task: { is: { status: "TODO" } } }, select: { id: true } });
    for (const v of open) {
      await tx.residentRequest.update({ where: { id: v.id }, data: { status: "CANCELLED", cancelledAt: now, cancelReason: "Suivi arrêté" } });
      await tx.task.updateMany({ where: { residentRequestId: v.id, organizationId, status: "TODO" }, data: { status: "CANCELLED", cancelledAt: now } });
    }
    await residentAudit(tx, organizationId, actorId, "resident.plan_ended", "resident_plan", p.id, { byResident, cancelledVisits: open.length });
  });
}

export async function endPlanAsResident(actor: Authorized, viewer: CoownerViewer, coproprieteId: string, planId: string) {
  const m = await membership(viewer, coproprieteId);
  await endPlan(viewer.organizationId, actor.user.id, planId, { coproOwnerId: m.ownerId, coproprieteId }, true);
}

export async function endPlanAsStaff(actor: Authorized, planId: string) {
  await endPlan(actor.organizationId, actor.user.id, planId, {}, false);
}

export interface PlanView {
  id: string;
  lot: string;
  lotId: string;
  copropriete: string;
  coproprieteId: string;
  resident: string;
  offer: string;
  visitsPerMonth: number;
  visitPriceCents: number;
  startsOn: string;
  endedOn: string | null;
  notes: string;
  nextVisit: string | null;
  reports: { id: string; serviceDate: string | null; doneAt: string | null }[];
}

const planSelect = {
  id: true,
  lotId: true,
  coproprieteId: true,
  visitsPerMonth: true,
  visitPriceCents: true,
  startsOn: true,
  endedOn: true,
  notes: true,
  lot: { select: { number: true, floor: true, building: { select: { name: true } } } },
  copropriete: { select: { name: true } },
  coproOwner: { select: { name: true } },
  offer: { select: { label: true } },
  visits: { orderBy: [{ serviceDate: "desc" }, { id: "asc" }], select: { id: true, status: true, serviceDate: true, doneAt: true }, take: 24 },
} satisfies Prisma.ResidentPlanSelect;

function planView(p: Prisma.ResidentPlanGetPayload<{ select: typeof planSelect }>, locale: string): PlanView {
  const next = p.visits.filter((v) => v.status === "SCHEDULED" && v.serviceDate).map((v) => isoOf(v.serviceDate!)).sort()[0] ?? null;
  return {
    id: p.id,
    lot: lotText(p.lot),
    lotId: p.lotId,
    copropriete: p.copropriete.name,
    coproprieteId: p.coproprieteId,
    resident: p.coproOwner.name,
    offer: pickText(p.offer.label, locale),
    visitsPerMonth: p.visitsPerMonth,
    visitPriceCents: p.visitPriceCents,
    startsOn: isoOf(p.startsOn),
    endedOn: p.endedOn ? isoOf(p.endedOn) : null,
    notes: p.notes,
    nextVisit: next,
    reports: p.visits.filter((v) => v.status === "DONE").map((v) => ({ id: v.id, serviceDate: v.serviceDate ? isoOf(v.serviceDate) : null, doneAt: v.doneAt?.toISOString() ?? null })),
  };
}

/** The resident's plans in a copropriété (active first). */
export async function myPlans(viewer: CoownerViewer, coproprieteId: string, locale: string): Promise<PlanView[]> {
  const m = await membership(viewer, coproprieteId);
  const rows = await db.residentPlan.findMany({ where: { organizationId: viewer.organizationId, coproprieteId, coproOwnerId: m.ownerId }, select: planSelect, orderBy: [{ endedOn: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }] });
  return rows.map((p) => planView(p, locale));
}

export async function staffPlans(organizationId: string): Promise<PlanView[]> {
  const rows = await db.residentPlan.findMany({ where: { organizationId }, select: planSelect, orderBy: [{ endedOn: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }], take: 300 });
  return rows.map((p) => planView(p, "fr"));
}

/**
 * Creates the visits due (lib/resident/plan.ts nextVisitDay) of the organization's active plans (or of one plan): a
 * request MONITORING scheduled on the organization's first slot, priced by the plan, with its task (unassigned).
 * Each plan's row is locked: two runs never create the same visit.
 */
export async function scheduleDueVisits(organizationId: string, today = todayIso(), planId?: string): Promise<number> {
  const plans = await db.residentPlan.findMany({ where: { organizationId, endedOn: null, ...(planId && { id: planId }) }, select: { id: true } });
  const settings = await residentSettings(organizationId);
  const slot = settings.slots[0];
  const created: string[] = [];
  for (const { id } of plans) {
    const visitId = await db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "resident_plans" WHERE "id" = ${id} AND "organizationId" = ${organizationId} AND "endedOn" IS NULL FOR UPDATE`;
      if (!locked.length) return null;
      const p = await tx.residentPlan.findUniqueOrThrow({ where: { id }, select: { id: true, coproprieteId: true, lotId: true, coproOwnerId: true, offerId: true, visitsPerMonth: true, visitPriceCents: true, visitCostCents: true, startsOn: true, endedOn: true, notes: true, coproOwner: { select: { user: { select: { id: true } } } }, offer: { select: { label: true, checklist: true } } } });
      const visits = await tx.residentRequest.findMany({ where: { planId: p.id, status: { not: "CANCELLED" } }, select: { status: true, serviceDate: true }, orderBy: { serviceDate: "desc" } });
      const day = nextVisitDay({ startsOn: isoOf(p.startsOn), endedOn: p.endedOn ? isoOf(p.endedOn) : null, visitsPerMonth: p.visitsPerMonth, lastVisitOn: visits[0]?.serviceDate ? isoOf(visits[0].serviceDate) : null, openVisit: visits.some((v) => v.status === "SCHEDULED") }, today);
      if (!day) return null;
      const vid = newRequestId();
      const title = `${pickText(p.offer.label, "fr")}`.slice(0, 160);
      await tx.residentRequest.create({
        data: {
          id: vid,
          organizationId,
          coproprieteId: p.coproprieteId,
          lotId: p.lotId,
          coproOwnerId: p.coproOwnerId,
          requesterId: null,
          kind: "MONITORING",
          status: "SCHEDULED",
          offerId: p.offerId,
          planId: p.id,
          title,
          description: p.notes,
          serviceDate: dayOf(day),
          startMinutes: slot.start,
          endMinutes: slot.end,
          quantity: 1,
          unitPriceCents: p.visitPriceCents,
          saleTotalCents: p.visitPriceCents,
          costTotalCents: p.visitCostCents,
          marginCents: p.visitPriceCents - p.visitCostCents,
          plannedAt: new Date(),
        },
      });
      await upsertResidentTask(tx, organizationId, { id: vid, kind: "MONITORING", title, offerChecklist: p.offer.checklist }, { day, start: slot.start, end: slot.end }, null, p.notes || undefined);
      await residentAudit(tx, organizationId, null, "resident.scheduled", "resident_request", vid, { via: "plan", planId: p.id, day });
      return vid;
    });
    if (visitId) created.push(visitId);
  }
  for (const v of created) await notifyResident(organizationId, v, "scheduled");
  return created.length;
}

/** Worker daily job `resident-visits`: every organization with active plans (the worker runs as « system »). */
export async function runResidentVisits(today = todayIso()): Promise<{ organizations: number; visits: number }> {
  const orgs = await db.residentPlan.findMany({ where: { endedOn: null }, select: { organizationId: true }, distinct: ["organizationId"] });
  let visits = 0;
  for (const o of orgs) visits += await scheduleDueVisits(o.organizationId, today);
  return { organizations: orgs.length, visits };
}
