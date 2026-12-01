import "server-only";
import { randomBytes } from "node:crypto";
import type { InspectionKind, InspectionStatus } from "@/lib/generated/prisma/enums";
import { drawSpotCheck as draw, inspectionBlockers, inspectionScore } from "@/lib/quality/operations";
import { fileStorage } from "@/lib/storage";
import { checkPhoto, IMAGE_EXTENSION } from "@/lib/storage/images";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";

/**
 * Inspections with reference photos (Lot 11, Breezeway-like). Associés describe each room of a home and take its
 * reference photo (« comme il faut »); an agent (or an associé) starts an inspection, sees the reference photo of each
 * room, takes theirs, says conform or not (with a note), and finishes it once every room has a photo and a verdict
 * (score = % of rooms conform; it counts in the home's quality score). « Contrôle aléatoire »: an associé draws one of
 * the homes cleaned in the last SPOT_CHECK_DAYS days (homes not inspected lately first) and inspects it themselves.
 * Photos are stored by lib/storage under inspections/<organizationId>/<listingId>/… and served by /media to the
 * organization's staff only. Associés see every inspection; an agent only theirs. Anything else is « introuvable ».
 */

export const SPOT_CHECK_DAYS = 7;
export const MAX_ROOMS = 30;

const notFound = () => new AppError(404, "NOT_FOUND", "Inspection introuvable.");
const isAdmin = (a: Authorized) => a.user.role === "ADMIN";

export interface RoomView {
  id: string;
  name: string;
  position: number;
  instructions: string;
  referenceUrl: string | null;
}

export async function listRooms(organizationId: string, listingId: string): Promise<RoomView[]> {
  const rows = await db.inspectionRoom.findMany({ where: { organizationId, listingId }, orderBy: [{ position: "asc" }, { id: "asc" }] });
  return rows.map((r) => ({ id: r.id, name: r.name, position: r.position, instructions: r.instructions, referenceUrl: r.referenceKey ? fileStorage().url(r.referenceKey) : null }));
}

function cleanRoom(input: { name: string; instructions: string }) {
  const name = input.name.trim();
  if (name.length < 1 || name.length > 80) throw new AppError(422, "INVALID_NAME", "Nom de la pièce : 1 à 80 caractères.");
  return { name, instructions: input.instructions.trim().slice(0, 500) };
}

export async function addRoom(actor: Authorized, listingId: string, input: { name: string; instructions: string }): Promise<{ id: string }> {
  const { organizationId } = actor;
  const room = cleanRoom(input);
  return db.$transaction(async (tx) => {
    const l = await tx.listing.findFirst({ where: { id: listingId, organizationId, category: "HOME" }, select: { id: true } });
    if (!l) throw new AppError(404, "NOT_FOUND", "Bien introuvable.");
    const count = await tx.inspectionRoom.count({ where: { listingId } });
    if (count >= MAX_ROOMS) throw new AppError(422, "TOO_MANY_ROOMS", `${MAX_ROOMS} pièces au maximum.`);
    const r = await tx.inspectionRoom.create({ data: { organizationId, listingId, ...room, position: count }, select: { id: true } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "inspection_room.created", targetType: "inspection_room", targetId: r.id, details: { listingId, name: room.name } });
    return r;
  });
}

export async function updateRoom(actor: Authorized, roomId: string, input: { name: string; instructions: string }): Promise<void> {
  const { organizationId } = actor;
  const room = cleanRoom(input);
  await db.$transaction(async (tx) => {
    const r = await tx.inspectionRoom.findFirst({ where: { id: roomId, organizationId }, select: { id: true } });
    if (!r) throw new AppError(404, "NOT_FOUND", "Pièce introuvable.");
    await tx.inspectionRoom.update({ where: { id: r.id }, data: room });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "inspection_room.updated", targetType: "inspection_room", targetId: r.id, details: { name: room.name } });
  });
}

export async function deleteRoom(actor: Authorized, roomId: string): Promise<void> {
  const { organizationId } = actor;
  const keys = await db.$transaction(async (tx) => {
    const r = await tx.inspectionRoom.findFirst({ where: { id: roomId, organizationId }, select: { id: true, name: true, listingId: true, referenceKey: true, checks: { select: { photoKey: true } } } });
    if (!r) throw new AppError(404, "NOT_FOUND", "Pièce introuvable.");
    await tx.inspectionRoom.delete({ where: { id: r.id } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "inspection_room.deleted", targetType: "inspection_room", targetId: r.id, details: { listingId: r.listingId, name: r.name } });
    return [r.referenceKey, ...r.checks.map((c) => c.photoKey)].filter((k): k is string => !!k);
  });
  for (const k of keys) await fileStorage().delete(k).catch(() => {});
}

async function storePhoto(organizationId: string, listingId: string, prefix: string, bytes: Uint8Array): Promise<string> {
  const check = checkPhoto(bytes);
  if (!check.ok) throw new AppError(422, "INVALID_PHOTO", check.message);
  const key = `inspections/${organizationId}/${listingId}/${prefix}-${randomBytes(12).toString("hex")}.${IMAGE_EXTENSION[check.type]}`;
  await fileStorage().put(key, bytes, check.type);
  return key;
}

export async function setReferencePhoto(actor: Authorized, roomId: string, bytes: Uint8Array): Promise<void> {
  const { organizationId } = actor;
  const r = await db.inspectionRoom.findFirst({ where: { id: roomId, organizationId }, select: { id: true, listingId: true } });
  if (!r) throw new AppError(404, "NOT_FOUND", "Pièce introuvable.");
  const key = await storePhoto(organizationId, r.listingId, "ref", bytes);
  let old: string | null = null;
  try {
    await db.$transaction(async (tx) => {
      const cur = await tx.inspectionRoom.findFirst({ where: { id: roomId, organizationId }, select: { referenceKey: true } });
      if (!cur) throw new AppError(404, "NOT_FOUND", "Pièce introuvable.");
      old = cur.referenceKey;
      await tx.inspectionRoom.update({ where: { id: roomId }, data: { referenceKey: key, referenceUpdatedAt: new Date() } });
      await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "inspection_room.reference_photo", targetType: "inspection_room", targetId: roomId, details: { replaced: !!old } });
    });
  } catch (e) {
    await fileStorage().delete(key).catch(() => {});
    throw e;
  }
  if (old) await fileStorage().delete(old).catch(() => {});
}

export interface InspectionSummary {
  id: string;
  listingId: string;
  listingTitle: string;
  kind: InspectionKind;
  status: InspectionStatus;
  inspectorName: string | null;
  startedAt: string;
  completedAt: string | null;
  score: number | null;
}

export async function listInspections(actor: Authorized, take = 100): Promise<InspectionSummary[]> {
  const rows = await db.inspection.findMany({
    where: { organizationId: actor.organizationId, ...(!isAdmin(actor) && { inspectorId: actor.user.id }) },
    select: { id: true, listingId: true, kind: true, status: true, startedAt: true, completedAt: true, score: true, listing: { select: { title: true } }, inspector: { select: { name: true } } },
    orderBy: [{ status: "asc" }, { startedAt: "desc" }],
    take,
  });
  return rows.map((i) => ({ id: i.id, listingId: i.listingId, listingTitle: i.listing.title, kind: i.kind, status: i.status, inspectorName: i.inspector?.name ?? null, startedAt: i.startedAt.toISOString(), completedAt: i.completedAt?.toISOString() ?? null, score: i.score }));
}

export interface InspectionDetail extends InspectionSummary {
  notes: string;
  checks: { id: string; roomId: string; roomName: string; instructions: string; referenceUrl: string | null; photoUrl: string | null; conforms: boolean | null; note: string }[];
  canEdit: boolean;
}

export async function getInspection(actor: Authorized, id: string): Promise<InspectionDetail | null> {
  const i = await db.inspection.findFirst({
    where: { id, organizationId: actor.organizationId, ...(!isAdmin(actor) && { inspectorId: actor.user.id }) },
    select: {
      id: true,
      listingId: true,
      kind: true,
      status: true,
      startedAt: true,
      completedAt: true,
      score: true,
      notes: true,
      inspectorId: true,
      listing: { select: { title: true } },
      inspector: { select: { name: true } },
      checks: { select: { id: true, roomId: true, photoKey: true, conforms: true, note: true, room: { select: { name: true, position: true, instructions: true, referenceKey: true } } } },
    },
  });
  if (!i) return null;
  const checks = [...i.checks].sort((a, b) => a.room.position - b.room.position || a.id.localeCompare(b.id));
  return {
    id: i.id,
    listingId: i.listingId,
    listingTitle: i.listing.title,
    kind: i.kind,
    status: i.status,
    inspectorName: i.inspector?.name ?? null,
    startedAt: i.startedAt.toISOString(),
    completedAt: i.completedAt?.toISOString() ?? null,
    score: i.score,
    notes: i.notes,
    canEdit: i.status === "IN_PROGRESS" && (isAdmin(actor) || i.inspectorId === actor.user.id),
    checks: checks.map((c) => ({
      id: c.id,
      roomId: c.roomId,
      roomName: c.room.name,
      instructions: c.room.instructions,
      referenceUrl: c.room.referenceKey ? fileStorage().url(c.room.referenceKey) : null,
      photoUrl: c.photoKey ? fileStorage().url(c.photoKey) : null,
      conforms: c.conforms,
      note: c.note,
    })),
  };
}

async function createInspection(actor: Authorized, listingId: string, kind: InspectionKind, taskId: string | null): Promise<{ id: string }> {
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    const l = await tx.listing.findFirst({ where: { id: listingId, organizationId, category: "HOME" }, select: { id: true } });
    if (!l) throw new AppError(404, "NOT_FOUND", "Bien introuvable.");
    const rooms = await tx.inspectionRoom.findMany({ where: { organizationId, listingId }, select: { id: true } });
    if (!rooms.length) throw new AppError(422, "NO_ROOMS", "Aucune pièce n'est décrite pour ce bien : un associé les ajoute dans Qualité.");
    if (taskId && !(await tx.task.findFirst({ where: { id: taskId, organizationId, listingId }, select: { id: true } }))) throw new AppError(404, "NOT_FOUND", "Tâche introuvable.");
    const i = await tx.inspection.create({ data: { organizationId, listingId, kind, inspectorId: actor.user.id, taskId, createdById: actor.user.id }, select: { id: true } });
    await tx.inspectionCheck.createMany({ data: rooms.map((r) => ({ organizationId, inspectionId: i.id, roomId: r.id })) });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "inspection.started", targetType: "inspection", targetId: i.id, details: { listingId, kind, rooms: rooms.length, taskId } });
    return i;
  });
}

/** An inspection of a home by the person signed in (agents and associés). */
export async function startInspection(actor: Authorized, listingId: string, taskId: string | null = null): Promise<{ id: string }> {
  return createInspection(actor, listingId, "ROUTINE", taskId);
}

/** « Contrôle aléatoire » (associés): draws a home cleaned in the last days and opens its inspection. */
export async function drawSpotCheck(actor: Authorized, random: number = Math.random(), now = new Date()): Promise<{ id: string; listingId: string }> {
  if (!isAdmin(actor)) throw new AppError(403, "FORBIDDEN", "Accès refusé.");
  const { organizationId } = actor;
  const since = new Date(now.getTime() - SPOT_CHECK_DAYS * 86_400_000);
  const cleaned = (await db.task.findMany({ where: { organizationId, type: "CLEANING", status: "DONE", completedAt: { gte: since }, listing: { inspectionRooms: { some: {} } } }, select: { listingId: true }, distinct: ["listingId"] })).flatMap((c) => (c.listingId ? [{ listingId: c.listingId }] : []));
  if (!cleaned.length) throw new AppError(409, "NOTHING_TO_DRAW", `Aucun bien avec des pièces décrites n'a été nettoyé ces ${SPOT_CHECK_DAYS} derniers jours.`);
  const last = await db.inspection.groupBy({ by: ["listingId"], where: { organizationId, listingId: { in: cleaned.map((c) => c.listingId) } }, _max: { startedAt: true } });
  const at = new Map(last.map((l) => [l.listingId, l._max.startedAt?.toISOString() ?? null]));
  const pick = draw(
    cleaned.map((c) => ({ listingId: c.listingId, lastInspectedAt: at.get(c.listingId) ?? null })).sort((a, b) => a.listingId.localeCompare(b.listingId)),
    random,
  )!;
  const i = await createInspection(actor, pick.listingId, "SPOT_CHECK", null);
  return { id: i.id, listingId: pick.listingId };
}

async function lockEditable(actor: Authorized, inspectionId: string) {
  const i = await db.inspection.findFirst({ where: { id: inspectionId, organizationId: actor.organizationId, ...(!isAdmin(actor) && { inspectorId: actor.user.id }) }, select: { id: true, status: true, listingId: true } });
  if (!i) throw notFound();
  if (i.status !== "IN_PROGRESS") throw new AppError(409, "INSPECTION_DONE", "Cette inspection est terminée.");
  return i;
}

/** A room's verdict, note and (optionally) the inspector's photo, replacing the earlier one. */
export async function recordCheck(actor: Authorized, inspectionId: string, roomId: string, input: { conforms: boolean | null; note: string }, photo?: Uint8Array | null): Promise<void> {
  const { organizationId } = actor;
  const i = await lockEditable(actor, inspectionId);
  const key = photo ? await storePhoto(organizationId, i.listingId, `insp-${inspectionId}`, photo) : null;
  let old: string | null = null;
  try {
    await db.$transaction(async (tx) => {
      const c = await tx.inspectionCheck.findFirst({ where: { inspectionId, roomId, organizationId }, select: { id: true, photoKey: true } });
      if (!c) throw new AppError(404, "NOT_FOUND", "Pièce introuvable.");
      const cur = await tx.inspection.findFirst({ where: { id: inspectionId, organizationId }, select: { status: true } });
      if (cur?.status !== "IN_PROGRESS") throw new AppError(409, "INSPECTION_DONE", "Cette inspection est terminée.");
      if (key) old = c.photoKey;
      await tx.inspectionCheck.update({ where: { id: c.id }, data: { conforms: input.conforms, note: input.note.trim().slice(0, 500), checkedAt: new Date(), checkedById: actor.user.id, ...(key && { photoKey: key }) } });
      await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "inspection.checked", targetType: "inspection", targetId: inspectionId, details: { roomId, conforms: input.conforms, photo: !!key } });
    });
  } catch (e) {
    if (key) await fileStorage().delete(key).catch(() => {});
    throw e;
  }
  if (old) await fileStorage().delete(old).catch(() => {});
}

export async function completeInspection(actor: Authorized, inspectionId: string, notes = ""): Promise<{ score: number }> {
  const { organizationId } = actor;
  await lockEditable(actor, inspectionId);
  return db.$transaction(async (tx) => {
    const checks = await tx.inspectionCheck.findMany({ where: { inspectionId, organizationId }, select: { photoKey: true, conforms: true, room: { select: { name: true } } } });
    const blockers = inspectionBlockers(checks.map((c) => ({ roomName: c.room.name, hasPhoto: !!c.photoKey, conforms: c.conforms })));
    if (blockers.length) throw new AppError(422, "INSPECTION_INCOMPLETE", `Photo et verdict manquants : ${blockers.join(", ")}.`);
    const score = inspectionScore(checks) ?? 0;
    const n = await tx.inspection.updateMany({ where: { id: inspectionId, organizationId, status: "IN_PROGRESS" }, data: { status: "DONE", completedAt: new Date(), score, notes: notes.trim().slice(0, 2000) } });
    if (n.count !== 1) throw new AppError(409, "INSPECTION_DONE", "Cette inspection est terminée.");
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "inspection.completed", targetType: "inspection", targetId: inspectionId, details: { score, rooms: checks.length, nonConform: checks.filter((c) => c.conforms === false).length } });
    return { score };
  });
}

/** The organization an inspection photo (reference or inspector's) belongs to, for /media; null otherwise. */
export async function inspectionPhotoAccess(storageKey: string): Promise<{ organizationId: string } | null> {
  const ref = await db.inspectionRoom.findUnique({ where: { referenceKey: storageKey }, select: { organizationId: true } });
  if (ref) return ref;
  return db.inspectionCheck.findUnique({ where: { photoKey: storageKey }, select: { organizationId: true } });
}
