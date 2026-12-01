import "server-only";
import { todayInTimeZone } from "@/lib/dates";
import type { Prisma } from "@/lib/generated/prisma/client";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { readSlots, type Slot } from "@/lib/resident/slots";
import { recordAudit, type AuditAction, type AuditEntry } from "../audit";
import { db } from "../db";
import { AppError } from "../errors";

/**
 * Services aux résidents (V2-6, lib/server/resident/): private services the organization sells to the residents of the
 * copropriétés it manages (the copropriétaires, COOWNER accounts) — maintenance on devis, gas bottles, home cleaning,
 * remote monitoring. Every function takes the caller's organization first and touches only its rows (row-level
 * security confines the request as well); a resident sees only their own requests and apartments (their copropriétaire
 * rows, lib/server/syndic/coowner.ts), anything else is « introuvable » (404).
 *
 * Money: billed by the organization to the resident, posted to the organization's journal (financial_entries, kind
 * RESIDENT_SERVICE: lib/finance/post.ts syncResidentFinance) when DONE — never to the copropriété's accounts (copro_*),
 * never to an owner's statement.
 */

export const RESIDENT_TZ = MARRAKECH_TIMEZONE;
export const requestNotFound = () => new AppError(404, "NOT_FOUND", "Demande introuvable.");

export const isoOf = (d: Date) => d.toISOString().slice(0, 10);
export const dayOf = (iso: string) => new Date(`${iso}T00:00:00Z`);

export function todayIso(now = Date.now()): string {
  return isoOf(todayInTimeZone(RESIDENT_TZ, now));
}

export interface ResidentSettings {
  leadHours: number;
  cancelNoticeHours: number;
  quoteValidityDays: number;
  slots: Slot[];
}

const FALLBACK_SLOTS: Slot[] = [{ start: 540, end: 720 }];

export async function residentSettings(organizationId: string, tx: Prisma.TransactionClient = db): Promise<ResidentSettings> {
  const o = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { residentLeadHours: true, residentCancelNoticeHours: true, residentQuoteValidityDays: true, residentSlots: true } });
  return { leadHours: o.residentLeadHours, cancelNoticeHours: o.residentCancelNoticeHours, quoteValidityDays: o.residentQuoteValidityDays, slots: readSlots(o.residentSlots) ?? FALLBACK_SLOTS };
}

export async function residentAudit(
  tx: Prisma.TransactionClient,
  organizationId: string,
  actorId: string | null,
  action: AuditAction,
  targetType: AuditEntry["targetType"],
  targetId: string,
  details: Prisma.InputJsonObject = {},
) {
  await recordAudit(tx, { organizationId, actorId, action, targetType, targetId, details });
}

/** Trimmed text within [min, max] characters, else a 422 with `message`. */
export function text(v: unknown, min: number, max: number, message: string): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (s.length < min || s.length > max) throw new AppError(422, "INVALID_FIELD", message);
  return s;
}

/** « Lot A12 · Bâtiment B · étage 3 ». */
export function lotText(lot: { number: string; floor: number | null; building: { name: string } | null }): string {
  return [`Lot ${lot.number}`, lot.building?.name, lot.floor != null ? `étage ${lot.floor}` : null].filter(Boolean).join(" · ");
}

/** The public origin of links in e-mails (BETTER_AUTH_URL), as the partner e-mails. */
export function publicBase(): string {
  return process.env.BETTER_AUTH_URL?.replace(/\/+$/, "") ?? "";
}
