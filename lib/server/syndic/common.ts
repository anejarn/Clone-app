import "server-only";
import { todayInTimeZone } from "@/lib/dates";
import type { Prisma } from "@/lib/generated/prisma/client";
import { recordAudit, type AuditAction, type AuditEntry } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";

/**
 * Shared helpers of the syndic (V2-5, lib/server/syndic/). Every function of these modules takes the caller's
 * organization first and reads or writes only rows of that organization (row-level security confines the request to
 * it as well); a copropriété, lot, call… of another organization is « introuvable » (404), as is one the copropriétaire
 * is not a member of (lib/server/syndic/coowner.ts). Dates of the copropriété's accounts are days in Marrakech.
 */

export const SYNDIC_TZ = "Africa/Casablanca";

/** Today in Marrakech, yyyy-MM-dd. */
export function todayIso(now = Date.now()): string {
  return todayInTimeZone(SYNDIC_TZ, now).toISOString().slice(0, 10);
}

export const isoOf = (d: Date) => d.toISOString().slice(0, 10);
export const dayOf = (iso: string) => new Date(`${iso}T00:00:00Z`);
export const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDay(v: unknown): v is string {
  return typeof v === "string" && ISO_DAY_RE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && isoOf(new Date(`${v}T00:00:00Z`)) === v;
}

export const coproNotFound = () => new AppError(404, "NOT_FOUND", "Copropriété introuvable.");

/** The copropriété of the organization (else 404). */
export async function findCopro(organizationId: string, id: string, tx: Prisma.TransactionClient = db) {
  const c = await tx.copropriete.findFirst({ where: { id, organizationId } });
  if (!c) throw coproNotFound();
  return c;
}

export type CoproRow = Awaited<ReturnType<typeof findCopro>>;

/** An audit entry of the syndic, with the copropriété's id in details. */
export async function syndicAudit(
  tx: Prisma.TransactionClient,
  actor: Authorized | null,
  organizationId: string,
  coproprieteId: string,
  action: AuditAction,
  targetType: AuditEntry["targetType"],
  targetId: string,
  details: Prisma.InputJsonObject = {},
) {
  await recordAudit(tx, { organizationId, actorId: actor?.user.id ?? null, action, targetType, targetId, details: { coproprieteId, ...details } });
}

/** Trimmed text, or an AppError with `message` when outside [min, max] characters. */
export function text(v: unknown, min: number, max: number, message: string): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (s.length < min || s.length > max) throw new AppError(422, "INVALID_FIELD", message);
  return s;
}

/** Lots sorted like the paper lists: by building name, then number (natural order). */
export const lotCollator = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });
