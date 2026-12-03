import { distanceMeters, type TaskPosition } from "@/lib/operations/geo";
import { checkinStatus, type CheckinStatus } from "@/lib/checkin/status";
import "server-only";
import { randomBytes } from "node:crypto";
import { addDays, isoDay } from "@/lib/admin/calendar";
import { canSeeAllTasks } from "@/lib/admin/sections";
import type { ManualTaskInput, TaskTimeInput } from "@/lib/admin/task-form";
import { todayInTimeZone } from "@/lib/dates";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { BookingSource, ResidentServiceKind, TaskStatus, TaskType } from "@/lib/generated/prisma/enums";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { blockersMessage, completionBlockers } from "@/lib/operations/checklist";
import { taskTitleText } from "@/lib/operations/labels";
import { staffMessages } from "@/lib/i18n/staff";
import { requestStaffLocale } from "@/lib/server/request-locale";
import { formatTimeOfDay, localDayAndMinutes, typedWindow } from "@/lib/operations/schedule";
import { checklistTemplates, itemsData } from "@/lib/operations/sync";
import { fileStorage } from "@/lib/storage";
import { checkPhoto, IMAGE_EXTENSION } from "@/lib/storage/images";
import { recordAudit } from "../audit";
import { notifyResidentTaskDone } from "../resident/notify";
import { residentTaskDone } from "../resident/tasks";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";

/**
 * Field tasks (Opérations, Mes tâches). Generated tasks come from lib/operations/sync.ts; this module reads them and
 * carries out what the team does with them. Every function takes the caller (from lib/server/authz.ts) or their
 * organization, and only touches that organization's rows: another organization's task, listing or member is
 * answered 404 / refused like an unknown one.
 *
 * Who sees what: an associé (ADMIN) sees and works on every task of the organization; an agent (AGENT) only on the
 * tasks assigned to them — an unassigned task, or a colleague's, is "not found" for an agent (canSeeAllTasks) —
 * unless they supervise the task's home (supervised_listings, lib/server/operations/supervision.ts): a supervisor sees
 * and works on every task of their homes. An agent may also take a free task (claimTask: nobody assigned, not started).
 * Assigning, re-timing, typing, cancelling and reopening tasks are for associés (the actions check the Opérations
 * section first). Working on a task: start it (TODO → IN_PROGRESS), tick its items, add photos, finish it
 * (IN_PROGRESS → DONE), which needs every item ticked and a photo for every item that requires one, checked here in
 * a transaction holding the task's row. Assignments, new times and status changes are audited; ticks and photos are
 * recorded on the task itself (who, when).
 */

/**
 * The tasks a member may read and work on, as a Prisma filter: every task for an associé; for an agent, the tasks
 * assigned to them and those of the homes they supervise.
 */
export function taskScope(actor: Authorized): Prisma.TaskWhereInput {
  if (canSeeAllTasks(actor.user.role)) return {};
  return { OR: [{ assigneeId: actor.user.id }, { listing: { supervisors: { some: { userId: actor.user.id } } } }] };
}

const taskNotFound = () => new AppError(404, "NOT_FOUND", "Tâche introuvable.");
const MAX_TASK_PHOTOS = 60;
export const TASK_LIST_LIMIT = 500;

const listSelect = {
  id: true,
  type: true,
  status: true,
  title: true,
  scheduledDate: true,
  startsAt: true,
  endsAt: true,
  turnover: true,
  notes: true,
  fieldNotes: true,
  bookingId: true,
  startedAt: true,
  completedAt: true,
  cancelledAt: true,
  startLat: true,
  startLng: true,
  startAccuracyM: true,
  startDistanceM: true,
  doneLat: true,
  doneLng: true,
  doneAccuracyM: true,
  doneDistanceM: true,
  assignee: { select: { id: true, name: true, phone: true } },
  listing: { select: { id: true, title: true, address: true, place: { select: { name: true, timezone: true } } } },
  // V2-6: a resident's service at their apartment (no listing): the copropriété's address and the lot.
  residentRequest: {
    select: {
      id: true,
      kind: true,
      lot: { select: { number: true, floor: true, building: { select: { name: true } } } },
      copropriete: { select: { name: true, address: true, city: true } },
      coproOwner: { select: { name: true, phone: true } },
      // V2 completion: a service asked by the owner of a managed home (no lot).
      listing: { select: { id: true, title: true, address: true, city: true, place: { select: { name: true, timezone: true } } } },
      ownerUser: { select: { name: true, phone: true } },
    },
  },
  booking: {
    select: {
      source: true,
      status: true,
      checkIn: true,
      checkOut: true,
      guestName: true,
      guestPhone: true,
      adults: true,
      children: true,
      guest: { select: { name: true, phone: true } },
      onlineCheckin: { select: { arrivalMinutes: true, submittedAt: true, validatedAt: true } },
    },
  },
  items: { select: { checkedAt: true, requiresPhoto: true, _count: { select: { photos: true } } } },
} satisfies Prisma.TaskSelect;

type ListRow = Prisma.TaskGetPayload<{ select: typeof listSelect }>;

/** A task as the team sees it; serializable (dates as strings), never an amount. */
export interface TaskView {
  id: string;
  type: TaskType;
  status: TaskStatus;
  /** The typed title, or the type's name. */
  title: string;
  /** The home; null for a resident's service (V2-6: `resident` instead). */
  listingId: string | null;
  /** The home's title, or « Résidence · Lot » for a resident's service. */
  listingTitle: string;
  address: string;
  placeName: string;
  /** V2-6: the resident's request this task carries out (maintenance, gas, cleaning, monitoring visit). */
  resident: { requestId: string; kind: ResidentServiceKind; name: string; phone: string | null } | null;
  /** Local day, yyyy-MM-dd. */
  scheduledDate: string;
  startsAt: string;
  endsAt: string;
  /** Local times, HH:MM. */
  startTime: string;
  endTime: string;
  turnover: boolean;
  notes: string | null;
  /** The agent's own remarks (Ma journée). */
  fieldNotes: string | null;
  /** Who does the task, with their phone (the team's own contact details, shown to the team). */
  assignee: { id: string; name: string; phone: string | null } | null;
  /** The stay it was generated from; null for a task typed by hand. */
  booking: {
    id: string;
    source: BookingSource;
    cancelled: boolean;
    checkIn: string;
    checkOut: string;
    guestName: string | null;
    guestPhone: string | null;
    guests: number;
    /** Lot 9a, welcome tasks: the arrival time the guest gave in the online check-in (HH:MM), and its status. */
    expectedArrival: string | null;
    checkinStatus: CheckinStatus;
  } | null;
  itemCount: number;
  checkedCount: number;
  /** Items that require a photo and have none yet. */
  missingPhotos: number;
  startedAt: string | null;
  completedAt: string | null;
  /** Pointage GPS: the readings at start and at the end (null: none given). */
  startPosition: PositionView | null;
  donePosition: PositionView | null;
  cancelledAt: string | null;
}

/** Where a task takes place: its home, or (V2-6) the resident's apartment. */
function placeOf(t: ListRow) {
  if (t.listing) return { listingId: t.listing.id, listingTitle: t.listing.title, address: t.listing.address, placeName: t.listing.place.name, timezone: t.listing.place.timezone };
  const r = t.residentRequest!;
  if (r.listing) return { listingId: null, listingTitle: r.listing.title, address: r.listing.address, placeName: r.listing.place.name, timezone: r.listing.place.timezone };
  if (!r.lot || !r.copropriete) return { listingId: null, listingTitle: "", address: "", placeName: "", timezone: MARRAKECH_TIMEZONE };
  const lot = [r.lot.building?.name, `Lot ${r.lot.number}`, r.lot.floor != null ? `étage ${r.lot.floor}` : null].filter(Boolean).join(" · ");
  return { listingId: null, listingTitle: `${r.copropriete.name} · ${lot}`, address: r.copropriete.address, placeName: r.copropriete.city, timezone: MARRAKECH_TIMEZONE };
}

function toView(t: ListRow): TaskView {
  const place = placeOf(t);
  const tz = place.timezone;
  const start = localDayAndMinutes(t.startsAt, tz);
  const end = localDayAndMinutes(t.endsAt, tz);
  return {
    id: t.id,
    type: t.type,
    status: t.status,
    // In the member's language (bound by checkAccess; French for the worker and the tests).
    title: taskTitleText(t.title, t.type, staffMessages(requestStaffLocale()).tasks),
    listingId: place.listingId,
    listingTitle: place.listingTitle,
    address: place.address,
    placeName: place.placeName,
    resident: t.residentRequest ? { requestId: t.residentRequest.id, kind: t.residentRequest.kind, name: (t.residentRequest.coproOwner ?? t.residentRequest.ownerUser)?.name ?? "", phone: (t.residentRequest.coproOwner ?? t.residentRequest.ownerUser)?.phone ?? null } : null,
    scheduledDate: isoDay(t.scheduledDate),
    startsAt: t.startsAt.toISOString(),
    endsAt: t.endsAt.toISOString(),
    startTime: formatTimeOfDay(start.minutes),
    endTime: formatTimeOfDay(end.minutes),
    turnover: t.turnover,
    notes: t.notes,
    fieldNotes: t.fieldNotes,
    assignee: t.assignee,
    booking:
      t.booking && t.bookingId
        ? {
            id: t.bookingId,
            source: t.booking.source,
            cancelled: t.booking.status === "CANCELLED",
            checkIn: isoDay(t.booking.checkIn),
            checkOut: isoDay(t.booking.checkOut),
            guestName: t.booking.guestName ?? t.booking.guest?.name ?? null,
            guestPhone: t.booking.guestPhone ?? t.booking.guest?.phone ?? null,
            guests: t.booking.adults + t.booking.children,
            expectedArrival: t.type === "CHECKIN" && t.booking.onlineCheckin?.arrivalMinutes != null ? formatTimeOfDay(t.booking.onlineCheckin.arrivalMinutes) : null,
            checkinStatus: checkinStatus(t.booking.onlineCheckin),
          }
        : null,
    itemCount: t.items.length,
    checkedCount: t.items.filter((i) => i.checkedAt).length,
    missingPhotos: t.items.filter((i) => i.requiresPhoto && i._count.photos === 0).length,
    startedAt: t.startedAt?.toISOString() ?? null,
    completedAt: t.completedAt?.toISOString() ?? null,
    startPosition: t.startLat !== null && t.startLng !== null ? { lat: t.startLat, lng: t.startLng, accuracyM: t.startAccuracyM, distanceM: t.startDistanceM } : null,
    donePosition: t.doneLat !== null && t.doneLng !== null ? { lat: t.doneLat, lng: t.doneLng, accuracyM: t.doneAccuracyM, distanceM: t.doneDistanceM } : null,
    cancelledAt: t.cancelledAt?.toISOString() ?? null,
  };
}

const order: Prisma.TaskOrderByWithRelationInput[] = [{ scheduledDate: "asc" }, { startsAt: "asc" }, { id: "asc" }];

/** Today in Marrakech: the default day of Opérations and Mes tâches. */
export function tasksToday(now = Date.now()): Date {
  return todayInTimeZone(MARRAKECH_TIMEZONE, now);
}

// ---------- Reading ----------

export interface TaskFilters {
  /** First day (local), included. */
  from: Date;
  /** Last day, excluded. */
  to: Date;
  listingId?: string;
  /** Supervision: only the tasks of these homes (an empty list: none). */
  listingIds?: readonly string[];
  /** A member's id, or "none" for unassigned tasks. */
  assignee?: string;
  /** Default: every status but CANCELLED. */
  status?: TaskStatus;
  type?: TaskType;
}

/** The organization's tasks over [from, to), filtered (Opérations, associés). */
export async function listTasks(organizationId: string, f: TaskFilters): Promise<{ items: TaskView[]; truncated: boolean }> {
  const rows = await db.task.findMany({
    where: {
      organizationId,
      scheduledDate: { gte: f.from, lt: f.to },
      ...(f.listingId && { listingId: f.listingId }),
      ...(f.listingIds && { AND: [{ listingId: { in: [...f.listingIds] } }] }),
      ...(f.assignee === "none" ? { assigneeId: null } : f.assignee ? { assigneeId: f.assignee } : {}),
      ...(f.status ? { status: f.status } : { status: { not: "CANCELLED" } }),
      ...(f.type && { type: f.type }),
    },
    select: listSelect,
    orderBy: order,
    take: TASK_LIST_LIMIT + 1,
  });
  return { items: rows.slice(0, TASK_LIST_LIMIT).map(toView), truncated: rows.length > TASK_LIST_LIMIT };
}

/** The tasks assigned to the caller over [from, to), cancelled ones left out (Mes tâches). */
export async function myTasks(actor: Authorized, from: Date, to: Date): Promise<TaskView[]> {
  const rows = await db.task.findMany({
    where: { organizationId: actor.organizationId, assigneeId: actor.user.id, scheduledDate: { gte: from, lt: to }, status: { not: "CANCELLED" } },
    select: listSelect,
    orderBy: order,
    take: TASK_LIST_LIMIT,
  });
  return rows.map(toView);
}

export interface TaskItemView {
  id: string;
  label: string;
  requiresPhoto: boolean;
  checked: boolean;
  checkedAt: string | null;
  photos: { id: string; url: string }[];
}

export interface TaskDetail extends TaskView {
  items: TaskItemView[];
  /** What still stops it from being done (lib/operations/checklist.ts). */
  blockers: { unchecked: string[]; missingPhotos: string[] };
}

/**
 * One task with its check-list and photos, for the caller: any task of the organization for an associé, only
 * their own for an agent; null otherwise (unknown, another organization's, a colleague's or unassigned).
 */
const detailSelect = {
  ...listSelect,
  items: {
    select: {
      id: true,
      label: true,
      requiresPhoto: true,
      checkedAt: true,
      position: true,
      photos: { select: { id: true, url: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      _count: { select: { photos: true } },
    },
    orderBy: { position: "asc" },
  },
} satisfies Prisma.TaskSelect;

export async function getTask(actor: Authorized, id: string): Promise<TaskDetail | null> {
  const row = await db.task.findFirst({
    where: { id, organizationId: actor.organizationId, ...taskScope(actor) },
    select: detailSelect,
  });
  return row && toDetail(row);
}

/**
 * « Ma journée »: the tasks assigned to the caller on [from, to) with their check-lists — what the phone keeps for
 * offline use. Only the caller's own tasks, whatever their role; cancelled ones left out.
 */
export async function myTaskDetails(actor: Authorized, from: Date, to: Date): Promise<TaskDetail[]> {
  const rows = await db.task.findMany({
    where: { organizationId: actor.organizationId, assigneeId: actor.user.id, scheduledDate: { gte: from, lt: to }, status: { not: "CANCELLED" } },
    select: detailSelect,
    orderBy: order,
    take: TASK_LIST_LIMIT,
  });
  return rows.map(toDetail);
}

function toDetail(row: Prisma.TaskGetPayload<{ select: typeof detailSelect }>): TaskDetail {
  const items: TaskItemView[] = row.items.map((i) => ({
    id: i.id,
    label: i.label,
    requiresPhoto: i.requiresPhoto,
    checked: !!i.checkedAt,
    checkedAt: i.checkedAt?.toISOString() ?? null,
    photos: i.photos,
  }));
  return {
    ...toView(row),
    items,
    blockers: completionBlockers(items.map((i) => ({ ...i, photoCount: i.photos.length }))),
  };
}

/** Members a task can be given to: active associés and agents of the organization. */
export async function taskAssignees(organizationId: string) {
  return db.user.findMany({
    where: { organizationId, role: { in: ["ADMIN", "AGENT"] }, deactivatedAt: null },
    select: { id: true, name: true, role: true },
    orderBy: [{ role: "desc" }, { name: "asc" }, { id: "asc" }],
  });
}

/** The organization's homes, for the filters and the manual task form. */
export async function taskListings(organizationId: string) {
  return db.listing.findMany({
    where: { organizationId, category: "HOME" },
    select: { id: true, title: true, address: true },
    orderBy: [{ title: "asc" }, { id: "asc" }],
  });
}

/** Counts for the dashboard: tasks today (not cancelled), and open tasks from today on with nobody assigned. */
export async function taskCounts(organizationId: string, today: Date): Promise<{ tasksToday: number; tasksUnassigned: number }> {
  const [tasksToday, tasksUnassigned] = await Promise.all([
    db.task.count({ where: { organizationId, scheduledDate: today, status: { not: "CANCELLED" } } }),
    db.task.count({ where: { organizationId, scheduledDate: { gte: today }, assigneeId: null, status: { in: ["TODO", "IN_PROGRESS"] } } }),
  ]);
  return { tasksToday, tasksUnassigned };
}

// ---------- Writing ----------

/** A recorded reading: where, how precise, and how far from the home (null: a resident's task, no home). */
export interface PositionView {
  lat: number;
  lng: number;
  accuracyM: number | null;
  distanceM: number | null;
}

/** The columns of a reading (`start…` or `done…`), with its distance to the task's home. */
async function positionData<P extends "start" | "done">(tx: Prisma.TransactionClient, t: Locked, prefix: P, pos: TaskPosition | null | undefined) {
  if (!pos) return {};
  const home = t.listingId ? await tx.listing.findUnique({ where: { id: t.listingId }, select: { lat: true, lng: true } }) : null;
  return { [`${prefix}Lat`]: pos.lat, [`${prefix}Lng`]: pos.lng, [`${prefix}AccuracyM`]: pos.accuracyM, [`${prefix}DistanceM`]: home ? distanceMeters(pos, home) : null };
}

export interface Locked {
  id: string;
  type: TaskType;
  status: TaskStatus;
  assigneeId: string | null;
  /** Null for a resident's task (V2-6: residentRequestId). */
  listingId: string | null;
  residentRequestId: string | null;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
}

/** Holds the task's row until the end of the transaction; 404 unless the caller may work on it. */
export async function lockTask(tx: Prisma.TransactionClient, actor: Authorized, taskId: string): Promise<Locked> {
  const rows = await tx.$queryRaw<Locked[]>`
    SELECT t."id", t."type", t."status", t."assigneeId", t."listingId", t."residentRequestId", t."startsAt", t."endsAt", COALESCE(p."timezone", ${MARRAKECH_TIMEZONE}) AS "timezone"
    FROM "tasks" t LEFT JOIN "listings" l ON l."id" = t."listingId" LEFT JOIN "places" p ON p."id" = l."placeId"
    WHERE t."id" = ${taskId} AND t."organizationId" = ${actor.organizationId}
    FOR UPDATE OF t`;
  const t = rows[0];
  if (!t) throw taskNotFound();
  if (!canSeeAllTasks(actor.user.role) && t.assigneeId !== actor.user.id) {
    // Not theirs: a supervisor of the task's home may still work on it.
    const supervised = t.listingId ? await tx.supervisedListing.count({ where: { userId: actor.user.id, listingId: t.listingId, organizationId: actor.organizationId } }) : 0;
    if (!supervised) throw taskNotFound();
  }
  return t;
}

const STATE_REFUSAL: Record<TaskStatus, string> = {
  TODO: "Commencez d'abord la tâche (« Commencer »).",
  IN_PROGRESS: "Cette tâche est déjà en cours.",
  DONE: "Cette tâche est déjà faite.",
  CANCELLED: "Cette tâche est annulée.",
};

export function requireStatus(t: Locked, allowed: readonly TaskStatus[]) {
  if (!allowed.includes(t.status)) throw new AppError(409, "TASK_STATE", STATE_REFUSAL[t.status]);
}

/** `offline`: the change was made in Ma journée without a connection and synced later (lib/server/operations/field-sync.ts). */
async function statusChanged(tx: Prisma.TransactionClient, actor: Authorized, t: Locked, to: TaskStatus, offline = false) {
  await recordAudit(tx, {
    organizationId: actor.organizationId,
    actorId: actor.user.id,
    action: "task.status_changed",
    targetType: "task",
    targetId: t.id,
    details: { type: t.type, from: t.status, to, ...(offline && { offline: true }) },
  });
}

/** A member a task can be given to, or 422 (another organization's account reads the same as an unknown one). */
async function assertAssignee(tx: Prisma.TransactionClient, organizationId: string, userId: string) {
  const ok = await tx.user.count({ where: { id: userId, organizationId, role: { in: ["ADMIN", "AGENT"] }, deactivatedAt: null } });
  if (!ok) throw new AppError(422, "INVALID_ASSIGNEE", "Choisissez un membre actif de l'équipe (associé ou agent).");
}

/** Gives a task to a member of the team, or takes it back (null). Associés only. */
export async function assignTask(actor: Authorized, taskId: string, assigneeId: string | null): Promise<void> {
  await db.$transaction(async (tx) => {
    const t = await lockTask(tx, actor, taskId);
    requireStatus(t, ["TODO", "IN_PROGRESS"]);
    if (t.assigneeId === assigneeId) return;
    if (assigneeId) await assertAssignee(tx, actor.organizationId, assigneeId);
    await tx.task.update({ where: { id: t.id }, data: { assigneeId } });
    await recordAudit(tx, {
      organizationId: actor.organizationId,
      actorId: actor.user.id,
      action: "task.assigned",
      targetType: "task",
      targetId: t.id,
      details: { type: t.type, from: t.assigneeId, to: assigneeId },
    });
  });
}

/** How far ahead an agent may take a free task (« Tâches à prendre »). */
export const FREE_TASK_DAYS = 14;

/** The free tasks from `from` on: nobody assigned, not started, not cancelled — what an agent may take. */
export async function freeTasks(organizationId: string, from: Date, days = FREE_TASK_DAYS): Promise<TaskView[]> {
  const rows = await db.task.findMany({
    where: { organizationId, assigneeId: null, status: "TODO", scheduledDate: { gte: from, lt: addDays(from, days) } },
    select: listSelect,
    orderBy: order,
    take: TASK_LIST_LIMIT,
  });
  return rows.map(toView);
}

/**
 * An agent (or an associé) takes a free task for themselves: it must still be free (nobody assigned, to do) when the
 * row is locked — two agents tapping at the same time: the first one gets it, the other is told. Audited as an
 * assignment (« task.assigned », self: true).
 */
export async function claimTask(actor: Authorized, taskId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; type: TaskType; status: TaskStatus; assigneeId: string | null }[]>`
      SELECT "id", "type", "status", "assigneeId" FROM "tasks" WHERE "id" = ${taskId} AND "organizationId" = ${actor.organizationId} FOR UPDATE`;
    const t = rows[0];
    if (!t || t.status === "CANCELLED") throw taskNotFound();
    if (t.assigneeId === actor.user.id) return;
    if (t.assigneeId || t.status !== "TODO") throw new AppError(409, "TASK_TAKEN", "Cette tâche vient d'être prise par quelqu'un d'autre.");
    await assertAssignee(tx, actor.organizationId, actor.user.id);
    await tx.task.update({ where: { id: t.id }, data: { assigneeId: actor.user.id } });
    await recordAudit(tx, {
      organizationId: actor.organizationId,
      actorId: actor.user.id,
      action: "task.assigned",
      targetType: "task",
      targetId: t.id,
      details: { type: t.type, from: null, to: actor.user.id, self: true },
    });
  });
}

/** Day and time window of a typed task, checked: today or later, at most two years ahead, ending after it starts. */
function typedSchedule(input: TaskTimeInput, timeZone: string, today: Date) {
  if (input.day < today) throw new AppError(422, "INVALID_DATE", "Choisissez aujourd'hui ou un jour à venir.");
  if (input.day > addDays(today, 730)) throw new AppError(422, "INVALID_DATE", "Au plus deux ans à l'avance.");
  const w = typedWindow(input.day, input.start, input.end, timeZone);
  if (!w) throw new AppError(422, "INVALID_TIME", "L'heure de fin doit être après l'heure de début.");
  return { scheduledDate: input.day, ...w };
}

/** New day and time window for a task not done yet. Associés only. A later change of the stay's dates moves it again. */
export async function rescheduleTask(actor: Authorized, taskId: string, input: TaskTimeInput, today?: Date): Promise<void> {
  await db.$transaction(async (tx) => {
    const t = await lockTask(tx, actor, taskId);
    requireStatus(t, ["TODO", "IN_PROGRESS"]);
    const when = typedSchedule(input, t.timezone, today ?? todayInTimeZone(t.timezone));
    await tx.task.update({ where: { id: t.id }, data: when });
    await recordAudit(tx, {
      organizationId: actor.organizationId,
      actorId: actor.user.id,
      action: "task.rescheduled",
      targetType: "task",
      targetId: t.id,
      details: { type: t.type, from: { startsAt: t.startsAt.toISOString(), endsAt: t.endsAt.toISOString() }, to: { startsAt: when.startsAt.toISOString(), endsAt: when.endsAt.toISOString() } },
    });
  });
}

/** A task typed by hand on a home of the organization (e.g. a cleaning after an owner's stay). Associés only. */
export async function createManualTask(actor: Authorized, input: ManualTaskInput, today?: Date): Promise<{ id: string }> {
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    const listing = await tx.listing.findFirst({ where: { id: input.listingId, organizationId, category: "HOME" }, select: { id: true, place: { select: { timezone: true } } } });
    if (!listing) throw new AppError(404, "NOT_FOUND", "Bien introuvable.");
    const when = typedSchedule(input, listing.place.timezone, today ?? todayInTimeZone(listing.place.timezone));
    if (input.assigneeId) await assertAssignee(tx, organizationId, input.assigneeId);
    const task = await tx.task.create({
      data: {
        organizationId,
        listingId: listing.id,
        type: input.type,
        title: input.title || null,
        notes: input.notes || null,
        assigneeId: input.assigneeId,
        createdById: actor.user.id,
        ...when,
      },
      select: { id: true },
    });
    const templates = await checklistTemplates(tx, organizationId);
    await tx.taskChecklistItem.createMany({ data: itemsData(organizationId, task.id, templates[input.type]) });
    await recordAudit(tx, {
      organizationId,
      actorId: actor.user.id,
      action: "task.created",
      targetType: "task",
      targetId: task.id,
      details: { type: input.type, listingId: listing.id, scheduledDate: isoDay(input.day), assigneeId: input.assigneeId },
    });
    return task;
  });
}

/** Changes a task's notes (associés). */
export async function updateTaskNotes(actor: Authorized, taskId: string, notes: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const t = await lockTask(tx, actor, taskId);
    await tx.task.update({ where: { id: t.id }, data: { notes: notes || null } });
  });
}

/** Cancels a task not done yet (associés). */
export async function cancelTask(actor: Authorized, taskId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const t = await lockTask(tx, actor, taskId);
    requireStatus(t, ["TODO", "IN_PROGRESS"]);
    await tx.task.update({ where: { id: t.id }, data: { status: "CANCELLED", cancelledAt: new Date() } });
    await statusChanged(tx, actor, t, "CANCELLED");
  });
}

/** Puts a done or cancelled task back to "à faire" (associés); its ticks and photos are kept. */
export async function reopenTask(actor: Authorized, taskId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const t = await lockTask(tx, actor, taskId);
    requireStatus(t, ["DONE", "CANCELLED"]);
    // V2-6: a resident's service done is billed and reported; it is not reopened from here.
    if (t.residentRequestId && t.status === "DONE") throw new AppError(409, "TASK_STATE", "Cette intervention chez un résident est terminée et facturée : elle ne se rouvre pas.");
    await tx.task.update({ where: { id: t.id }, data: { status: "TODO", startedAt: null, completedAt: null, cancelledAt: null, startLat: null, startLng: null, startAccuracyM: null, startDistanceM: null, doneLat: null, doneLng: null, doneAccuracyM: null, doneDistanceM: null } });
    await statusChanged(tx, actor, t, "TODO");
  });
}

/** À faire → en cours (the agent it is assigned to, or an associé). */
export async function startTask(actor: Authorized, taskId: string, position?: TaskPosition | null): Promise<void> {
  await db.$transaction(async (tx) => startLocked(tx, actor, await lockTask(tx, actor, taskId), false, position));
}

/** The steps below take a task already locked by the caller's transaction (also used by field-sync.ts). */
export async function startLocked(tx: Prisma.TransactionClient, actor: Authorized, t: Locked, offline = false, position?: TaskPosition | null): Promise<void> {
  requireStatus(t, ["TODO"]);
  await tx.task.update({ where: { id: t.id }, data: { status: "IN_PROGRESS", startedAt: new Date(), ...(await positionData(tx, t, "start", position)) } });
  await statusChanged(tx, actor, t, "IN_PROGRESS", offline);
}

/** Ticks or unticks an item of a task in progress. */
export async function setItemChecked(actor: Authorized, taskId: string, itemId: string, checked: boolean): Promise<void> {
  await db.$transaction(async (tx) => setItemCheckedLocked(tx, actor, await lockTask(tx, actor, taskId), itemId, checked));
}

export async function setItemCheckedLocked(tx: Prisma.TransactionClient, actor: Authorized, t: Locked, itemId: string, checked: boolean): Promise<void> {
  requireStatus(t, ["IN_PROGRESS"]);
  const r = await tx.taskChecklistItem.updateMany({
    where: { id: itemId, taskId: t.id },
    data: checked ? { checkedAt: new Date(), checkedById: actor.user.id } : { checkedAt: null, checkedById: null },
  });
  if (r.count === 0) throw new AppError(404, "ITEM_NOT_FOUND", "Élément introuvable.");
}

/** The agent's remarks on a task not cancelled (Ma journée); empty clears them. */
export async function setFieldNotesLocked(tx: Prisma.TransactionClient, t: Locked, notes: string): Promise<void> {
  requireStatus(t, ["TODO", "IN_PROGRESS", "DONE"]);
  await tx.task.update({ where: { id: t.id }, data: { fieldNotes: notes || null } });
}

/**
 * Stores a photo of a task in progress (JPEG, PNG or WebP, checked by content, 5 MB at most), for one of its items.
 * The file is written first and removed again if the row can't be.
 */
export async function addTaskPhoto(actor: Authorized, taskId: string, itemId: string, bytes: Uint8Array): Promise<{ id: string; url: string }> {
  // Refuse at once what the caller can't touch, before writing any file.
  const visible = await db.task.findFirst({
    where: { id: taskId, organizationId: actor.organizationId, ...taskScope(actor) },
    select: { id: true },
  });
  if (!visible) throw taskNotFound();
  const key = await storeTaskPhotoFile(actor, taskId, bytes);
  try {
    return await db.$transaction(async (tx) => insertTaskPhotoLocked(tx, actor, await lockTask(tx, actor, taskId), itemId, key));
  } catch (e) {
    await fileStorage().delete(key).catch(() => {});
    throw e;
  }
}

/** Writes a checked photo to the store under the task's prefix; returns its key (the caller removes it on failure). */
export async function storeTaskPhotoFile(actor: Authorized, taskId: string, bytes: Uint8Array): Promise<string> {
  const check = checkPhoto(bytes);
  if (!check.ok) throw new AppError(422, "INVALID_PHOTO", check.message);
  const key = `tasks/${actor.organizationId}/${taskId}/${randomBytes(16).toString("hex")}.${IMAGE_EXTENSION[check.type]}`;
  await fileStorage().put(key, bytes, check.type);
  return key;
}

/** The photo's row, for an item of a task in progress (60 photos at most per task). */
export async function insertTaskPhotoLocked(tx: Prisma.TransactionClient, actor: Authorized, t: Locked, itemId: string, key: string): Promise<{ id: string; url: string }> {
  requireStatus(t, ["IN_PROGRESS"]);
  const item = await tx.taskChecklistItem.findFirst({ where: { id: itemId, taskId: t.id }, select: { id: true } });
  if (!item) throw new AppError(404, "ITEM_NOT_FOUND", "Élément introuvable.");
  if ((await tx.taskPhoto.count({ where: { taskId: t.id } })) >= MAX_TASK_PHOTOS) {
    throw new AppError(422, "TOO_MANY_PHOTOS", `${MAX_TASK_PHOTOS} photos au maximum par tâche.`);
  }
  return tx.taskPhoto.create({
    data: { organizationId: actor.organizationId, taskId: t.id, itemId: item.id, storageKey: key, url: fileStorage().url(key), uploadedById: actor.user.id },
    select: { id: true, url: true },
  });
}

/** Deletes a photo of a task in progress, and its file. */
export async function deleteTaskPhoto(actor: Authorized, taskId: string, photoId: string): Promise<void> {
  const removed = await db.$transaction(async (tx) => {
    const t = await lockTask(tx, actor, taskId);
    requireStatus(t, ["IN_PROGRESS"]);
    const photo = await tx.taskPhoto.findFirst({ where: { id: photoId, taskId: t.id }, select: { id: true, storageKey: true } });
    if (!photo) throw new AppError(404, "NOT_FOUND", "Photo introuvable.");
    await tx.taskPhoto.delete({ where: { id: photo.id } });
    return photo;
  });
  await fileStorage().delete(removed.storageKey).catch((e) => console.error("task photo file not deleted", e));
}

/** En cours → fait, only with every item ticked and every required photo (422 TASK_INCOMPLETE otherwise). */
export async function completeTask(actor: Authorized, taskId: string, position?: TaskPosition | null): Promise<void> {
  await db.$transaction(async (tx) => completeLocked(tx, actor, await lockTask(tx, actor, taskId), false, position));
  // V2-6: the resident is told (and gets the report) once the transaction is committed.
  await notifyResidentTaskDone(actor.organizationId, taskId);
}

export async function completeLocked(tx: Prisma.TransactionClient, actor: Authorized, t: Locked, offline = false, position?: TaskPosition | null): Promise<void> {
  requireStatus(t, ["IN_PROGRESS"]);
  const items = await tx.taskChecklistItem.findMany({
    where: { taskId: t.id },
    select: { id: true, label: true, requiresPhoto: true, checkedAt: true, _count: { select: { photos: true } } },
    orderBy: { position: "asc" },
  });
  const blockers = completionBlockers(items.map((i) => ({ id: i.id, label: i.label, requiresPhoto: i.requiresPhoto, checked: !!i.checkedAt, photoCount: i._count.photos })));
  if (blockers.unchecked.length || blockers.missingPhotos.length) throw new AppError(422, "TASK_INCOMPLETE", blockersMessage(blockers));
  await tx.task.update({ where: { id: t.id }, data: { status: "DONE", completedAt: new Date(), ...(await positionData(tx, t, "done", position)) } });
  await statusChanged(tx, actor, t, "DONE", offline);
  // V2-6: the task of a resident's service — the request is done with it (journal posting in this transaction).
  if (t.residentRequestId) await residentTaskDone(tx, actor.organizationId, actor.user.id, t.id, t.residentRequestId);
}

/** The organization a task photo belongs to (for app/media), or null when the key is no task photo. */
export async function taskPhotoAccess(storageKey: string): Promise<{ organizationId: string } | null> {
  return db.taskPhoto.findUnique({ where: { storageKey }, select: { organizationId: true } });
}

/**
 * Lot 11: a task the system creates (a preventive maintenance due, a consumable to restock), type OTHER with a title,
 * on `day` (a local day, UTC midnight; today at the earliest) from 09:00 to 12:00, unassigned, with the organization's
 * OTHER check-list. Audited with a null actor (via names what created it). Inside the caller's transaction.
 */
export async function createSystemTask(
  tx: Prisma.TransactionClient,
  organizationId: string,
  input: { listingId: string; title: string; day: Date; notes?: string; via: string },
): Promise<{ id: string }> {
  const listing = await tx.listing.findFirst({ where: { id: input.listingId, organizationId }, select: { id: true, place: { select: { timezone: true } } } });
  if (!listing) throw new AppError(404, "NOT_FOUND", "Bien introuvable.");
  const today = todayInTimeZone(listing.place.timezone);
  const day = input.day < today ? today : input.day;
  const w = typedWindow(day, 9 * 60, 12 * 60, listing.place.timezone)!;
  const task = await tx.task.create({
    data: { organizationId, listingId: listing.id, type: "OTHER", title: input.title.slice(0, 120), notes: input.notes?.slice(0, 1000) || null, scheduledDate: day, ...w },
    select: { id: true },
  });
  const templates = await checklistTemplates(tx, organizationId);
  await tx.taskChecklistItem.createMany({ data: itemsData(organizationId, task.id, templates.OTHER) });
  await recordAudit(tx, { organizationId, actorId: null, action: "task.created", targetType: "task", targetId: task.id, details: { type: "OTHER", listingId: listing.id, scheduledDate: isoDay(day), via: input.via } });
  return task;
}
