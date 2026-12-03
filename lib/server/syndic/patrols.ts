import "server-only";
import { randomBytes } from "node:crypto";
import { distanceMeters, type TaskPosition } from "@/lib/operations/geo";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { text } from "./common";

/**
 * Rondes de sécurité (syndic): the checkpoints of a residence and the guards' passages.
 * - A checkpoint (« Entrée principale », « Parking -1 ») has a secret token printed as a QR code at the spot; the
 *   associés manage them from the copropriété's « Rondes » tab.
 * - A guard (an agent's account) scans the code with their phone: the page it opens records the passage — who, when,
 *   and the phone's position when it gives one. The address holds the token: opening it is the proof of passage;
 *   the position confirms it (distance to the point, whose own position is the first precise passage's).
 * - Two passages of the same guard at the same point within REPEAT_MINUTES are one.
 * Everything is confined to the caller's organization (« introuvable » otherwise).
 */

export const POINT_NAME_MAX = 80;
export const NOTE_MAX = 500;
export const REPEAT_MINUTES = 2;
/** A reading this precise (metres) may fix a checkpoint's position. */
export const FIX_ACCURACY_M = 50;
export const JOURNAL_DAYS = 14;

const pointNotFound = () => new AppError(404, "NOT_FOUND", "Point de passage introuvable.");
const coproNotFound = () => new AppError(404, "NOT_FOUND", "Copropriété introuvable.");
const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;

function requireAdmin(actor: Authorized) {
  if (actor.user.role !== "ADMIN") throw new AppError(403, "FORBIDDEN", "Réservé aux associés.");
}

export interface PatrolPointView {
  id: string;
  name: string;
  token: string;
  active: boolean;
  located: boolean;
  lastScan: { at: string; by: string } | null;
}

const lastScanOf = (scans: { scannedAt: Date; user: { name: string } }[]) => (scans[0] ? { at: scans[0].scannedAt.toISOString(), by: scans[0].user.name } : null);

/** The checkpoints of a copropriété, in order, each with its last passage. */
export async function patrolPoints(actor: Authorized, coproprieteId: string, opts: { activeOnly?: boolean } = {}): Promise<PatrolPointView[]> {
  const rows = await db.patrolPoint.findMany({
    where: { organizationId: actor.organizationId, coproprieteId, ...(opts.activeOnly && { active: true }) },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    select: { id: true, name: true, token: true, active: true, lat: true, scans: { orderBy: { scannedAt: "desc" }, take: 1, select: { scannedAt: true, user: { select: { name: true } } } } },
  });
  return rows.map((p) => ({ id: p.id, name: p.name, token: p.token, active: p.active, located: p.lat !== null, lastScan: lastScanOf(p.scans) }));
}

export async function createPatrolPoint(actor: Authorized, coproprieteId: string, input: { name: string }): Promise<string> {
  requireAdmin(actor);
  const name = text(input.name, 1, POINT_NAME_MAX, `Nom du point : 1 à ${POINT_NAME_MAX} caractères.`);
  const copro = await db.copropriete.findFirst({ where: { id: coproprieteId, organizationId: actor.organizationId }, select: { id: true } });
  if (!copro) throw coproNotFound();
  const position = await db.patrolPoint.count({ where: { organizationId: actor.organizationId, coproprieteId } });
  const p = await db.patrolPoint.create({ data: { organizationId: actor.organizationId, coproprieteId, name, position, token: randomBytes(24).toString("base64url") } });
  return p.id;
}

/** Puts a checkpoint out of use (or back): its past passages stay in the journal. */
export async function setPatrolPointActive(actor: Authorized, pointId: string, active: boolean): Promise<void> {
  requireAdmin(actor);
  const r = await db.patrolPoint.updateMany({ where: { id: pointId, organizationId: actor.organizationId }, data: { active } });
  if (r.count === 0) throw pointNotFound();
}

/** Forgets a checkpoint's position (the code was moved): the next precise passage fixes it again. */
export async function resetPatrolPointPosition(actor: Authorized, pointId: string): Promise<void> {
  requireAdmin(actor);
  const r = await db.patrolPoint.updateMany({ where: { id: pointId, organizationId: actor.organizationId }, data: { lat: null, lng: null } });
  if (r.count === 0) throw pointNotFound();
}

export interface ScannedPoint {
  id: string;
  name: string;
  coproName: string;
  active: boolean;
}

/** The checkpoint a scanned code leads to, for a member of its organization; null otherwise. */
export async function patrolPointByToken(actor: Authorized, token: string): Promise<ScannedPoint | null> {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) return null;
  const p = await db.patrolPoint.findFirst({ where: { token, organizationId: actor.organizationId }, select: { id: true, name: true, active: true, copropriete: { select: { name: true } } } });
  return p ? { id: p.id, name: p.name, coproName: p.copropriete.name, active: p.active } : null;
}

export interface ScanResult {
  scanId: string;
  /** False when this passage was already recorded a moment ago. */
  recorded: boolean;
  distanceM: number | null;
}

/** Records the caller's passage at the checkpoint of a scanned code. */
export async function recordPatrolScan(actor: Authorized, token: string, position: TaskPosition | null, note = "", now = new Date()): Promise<ScanResult> {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) throw pointNotFound();
  const clean = note.trim().slice(0, NOTE_MAX);
  return db.$transaction(async (tx) => {
    const p = await tx.patrolPoint.findFirst({ where: { token, organizationId: actor.organizationId }, select: { id: true, active: true, lat: true, lng: true } });
    if (!p) throw pointNotFound();
    if (!p.active) throw new AppError(409, "POINT_INACTIVE", "Ce point de passage n'est plus utilisé.");
    const recent = await tx.patrolScan.findFirst({
      where: { pointId: p.id, userId: actor.user.id, scannedAt: { gt: new Date(now.getTime() - REPEAT_MINUTES * 60_000) } },
      orderBy: { scannedAt: "desc" },
      select: { id: true, distanceM: true },
    });
    if (recent) return { scanId: recent.id, recorded: false, distanceM: recent.distanceM };
    let distanceM: number | null = null;
    if (position && p.lat !== null && p.lng !== null) distanceM = distanceMeters(position, { lat: p.lat, lng: p.lng });
    else if (position && position.accuracyM !== null && position.accuracyM <= FIX_ACCURACY_M) {
      // The first precise passage tells where the point is.
      await tx.patrolPoint.update({ where: { id: p.id }, data: { lat: position.lat, lng: position.lng } });
      distanceM = 0;
    }
    const scan = await tx.patrolScan.create({
      data: { organizationId: actor.organizationId, pointId: p.id, userId: actor.user.id, scannedAt: now, lat: position?.lat ?? null, lng: position?.lng ?? null, accuracyM: position?.accuracyM ?? null, distanceM, note: clean || null },
    });
    return { scanId: scan.id, recorded: true, distanceM };
  });
}

export interface PatrolScanView {
  id: string;
  at: string;
  pointName: string;
  coproName: string;
  guard: { id: string; name: string; phone: string | null };
  position: { lat: number; lng: number; accuracyM: number | null; distanceM: number | null } | null;
  note: string | null;
}

/**
 * The journal of passages, latest first: an associé every guard's (of one copropriété when given), an agent their
 * own. `since`: JOURNAL_DAYS by default.
 */
export async function patrolScans(actor: Authorized, opts: { coproprieteId?: string; since?: Date; take?: number } = {}): Promise<PatrolScanView[]> {
  const since = opts.since ?? new Date(Date.now() - JOURNAL_DAYS * 86_400_000);
  const rows = await db.patrolScan.findMany({
    where: {
      organizationId: actor.organizationId,
      scannedAt: { gte: since },
      ...(actor.user.role !== "ADMIN" && { userId: actor.user.id }),
      ...(opts.coproprieteId && { point: { coproprieteId: opts.coproprieteId } }),
    },
    orderBy: { scannedAt: "desc" },
    take: opts.take ?? 300,
    select: { id: true, scannedAt: true, lat: true, lng: true, accuracyM: true, distanceM: true, note: true, user: { select: { id: true, name: true, phone: true } }, point: { select: { name: true, copropriete: { select: { name: true } } } } },
  });
  return rows.map((r) => ({
    id: r.id,
    at: r.scannedAt.toISOString(),
    pointName: r.point.name,
    coproName: r.point.copropriete.name,
    guard: r.user,
    position: r.lat !== null && r.lng !== null ? { lat: r.lat, lng: r.lng, accuracyM: r.accuracyM, distanceM: r.distanceM } : null,
    note: r.note,
  }));
}

/** For a guard: the residences that have checkpoints in use, each point with its last passage. */
export async function patrolResidences(actor: Authorized): Promise<{ id: string; name: string; points: Omit<PatrolPointView, "token">[] }[]> {
  const rows = await db.copropriete.findMany({
    where: { organizationId: actor.organizationId, patrolPoints: { some: { active: true } } },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      patrolPoints: { where: { active: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true, name: true, active: true, lat: true, scans: { orderBy: { scannedAt: "desc" }, take: 1, select: { scannedAt: true, user: { select: { name: true } } } } } },
    },
  });
  return rows.map((c) => ({ id: c.id, name: c.name, points: c.patrolPoints.map((p) => ({ id: p.id, name: p.name, active: p.active, located: p.lat !== null, lastScan: lastScanOf(p.scans) })) }));
}
