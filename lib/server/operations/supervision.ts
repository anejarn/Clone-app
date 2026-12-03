import "server-only";
import { canSeeAllTasks } from "@/lib/admin/sections";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { addDays } from "@/lib/admin/calendar";
import { assignTask, tasksToday } from "./tasks";

/**
 * Supervisors (« superviseur »): an agent with a portfolio of homes (supervised_listings, « lot d'appartements »).
 * They see every field task of these homes — whoever does it, or nobody — with the agent's contact details and the
 * task's progress, and assign them. An associé supervises every home. An agent with no portfolio is a plain agent:
 * their own tasks, and the free ones they may take (lib/server/operations/tasks.ts, claimTask).
 * The portfolio is set by an associé from the member's page (Utilisateurs), audited.
 */

/** The homes whose tasks the caller supervises: `null` = every home of the organization (associés). */
export async function supervisedListingIds(actor: Authorized): Promise<string[] | null> {
  if (canSeeAllTasks(actor.user.role)) return null;
  const rows = await db.supervisedListing.findMany({ where: { organizationId: actor.organizationId, userId: actor.user.id }, select: { listingId: true } });
  return rows.map((r) => r.listingId);
}

/** The homes a member supervises (the member's page, Utilisateurs). */
export async function supervisedListingsOf(organizationId: string, userId: string): Promise<string[]> {
  const rows = await db.supervisedListing.findMany({ where: { organizationId, userId }, select: { listingId: true } });
  return rows.map((r) => r.listingId);
}

/**
 * Replaces an agent's portfolio. The member must be an active AGENT of the caller's organization and every home one of
 * its homes: anything else is refused like an unknown id. The caller's role is checked by the action (Utilisateurs).
 */
export async function setSupervisedListings(actor: Authorized, userId: string, listingIds: readonly string[]): Promise<void> {
  const wanted = [...new Set(listingIds)];
  await db.$transaction(async (tx) => {
    const member = await tx.user.findFirst({ where: { id: userId, organizationId: actor.organizationId, role: "AGENT", deactivatedAt: null }, select: { id: true } });
    if (!member) throw new AppError(422, "INVALID_SUPERVISOR", "Seul un agent terrain actif peut superviser des logements.");
    const homes = wanted.length ? await tx.listing.count({ where: { id: { in: wanted }, organizationId: actor.organizationId, category: "HOME" } }) : 0;
    if (homes !== wanted.length) throw new AppError(422, "INVALID_LISTING", "Logement introuvable.");
    const before = await tx.supervisedListing.findMany({ where: { organizationId: actor.organizationId, userId }, select: { listingId: true } });
    const had = new Set(before.map((r) => r.listingId));
    const added = wanted.filter((id) => !had.has(id));
    const removed = [...had].filter((id) => !wanted.includes(id));
    if (!added.length && !removed.length) return;
    if (removed.length) await tx.supervisedListing.deleteMany({ where: { organizationId: actor.organizationId, userId, listingId: { in: removed } } });
    if (added.length) await tx.supervisedListing.createMany({ data: added.map((listingId) => ({ organizationId: actor.organizationId, userId, listingId })) });
    await recordAudit(tx, {
      organizationId: actor.organizationId,
      actorId: actor.user.id,
      action: "user.supervision_changed",
      targetType: "user",
      targetId: userId,
      details: { homes: wanted.length, added: added.length, removed: removed.length },
    });
  });
}

/**
 * A supervisor gives a task of their homes to a member of the team, or takes it back (null). Stricter than working on
 * a task: the task's home must be in the caller's portfolio (or the caller an associé) — a plain agent can't hand their
 * own task to a colleague this way. Same rules and audit as the associés' assignment (assignTask).
 */
export async function assignSupervisedTask(actor: Authorized, taskId: string, assigneeId: string | null): Promise<void> {
  if (!canSeeAllTasks(actor.user.role)) {
    const ok = await db.task.count({
      where: { id: taskId, organizationId: actor.organizationId, listing: { supervisors: { some: { userId: actor.user.id } } } },
    });
    if (!ok) throw new AppError(404, "NOT_FOUND", "Tâche introuvable.");
  }
  await assignTask(actor, taskId, assigneeId);
}

/** How far back and ahead an agent's own tasks open a home's calendar and bookings to them. */
export const AGENT_HOME_WINDOW = { pastDays: 7, futureDays: 60 } as const;

/**
 * The homes whose calendar and bookings the caller may read: `null` = every home (associés). An agent: the homes they
 * supervise, and those where a task is assigned to them (not cancelled) from a week ago to two months ahead — what
 * they need to prepare their work, nothing else. Each user type sees only what concerns them.
 */
export async function staffHomeScope(actor: Authorized, today: Date = tasksToday()): Promise<string[] | null> {
  if (canSeeAllTasks(actor.user.role)) return null;
  const [supervised, mine] = await Promise.all([
    db.supervisedListing.findMany({ where: { organizationId: actor.organizationId, userId: actor.user.id }, select: { listingId: true } }),
    db.task.findMany({
      where: {
        organizationId: actor.organizationId,
        assigneeId: actor.user.id,
        listingId: { not: null },
        status: { not: "CANCELLED" },
        scheduledDate: { gte: addDays(today, -AGENT_HOME_WINDOW.pastDays), lt: addDays(today, AGENT_HOME_WINDOW.futureDays) },
      },
      select: { listingId: true },
      distinct: ["listingId"],
    }),
  ]);
  return [...new Set([...supervised.map((r) => r.listingId), ...mine.map((r) => r.listingId!)])];
}
