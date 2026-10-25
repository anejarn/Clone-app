import "server-only";
import { addDays } from "@/lib/admin/calendar";
import { signatureContext } from "@/lib/checkin/crypto";
import type { SignatureEvidence } from "@/lib/checkin/signature";
import { rulesStillSigned } from "@/lib/checkin/signature";
import { checkinStatus, type CheckinStatus } from "@/lib/checkin/status";
import { formatDateTime } from "@/lib/format";
import { formatTimeOfDay } from "@/lib/operations/schedule";
import { SecretDecryptError } from "@/lib/secrets/envelope";
import { decryptIdentity } from "@/lib/secrets/identity";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { assertWritable, capturesToday, lockBooking, resolveScope, type CaptureScope } from "../declarations/travelers";

/**
 * The team's side of the online check-in (Lot 9a). Same scopes and rule as the Lot 5 fiches
 * (lib/server/declarations/travelers.ts): an associé from Déclarations or the booking (scope { bookingId }), the agent of
 * the welcome task assigned to them today or tomorrow (scope { taskId }); another organization's stay is « introuvable ».
 *
 * The fiches the guest sent are « reçues en ligne — à vérifier »: the team corrects them with the usual fiche screens
 * and then validates the check-in (« Valider l'enregistrement »), which marks them verified and locks the check-in for
 * the guest. Before that they are never declared, exported or used to close the taxe de séjour (./review guard).
 * The signature's evidence (typed name, IP hash, user agent) is decrypted for associés only, audited « checkin.viewed ».
 */

export interface TeamCheckin {
  status: CheckinStatus;
  arrivalTime: string | null;
  submittedAt: string | null;
  validatedAt: string | null;
  validatedBy: string | null;
  pendingFiches: number;
  onlineFiches: number;
  signature: {
    signedAt: string;
    rulesLocale: string;
    rulesHash: string;
    rulesText: string;
    /** The home's rules in that language are still the text signed. */
    rulesUnchanged: boolean;
    /** Associés only. */
    evidence: { fullName: string; ipRecorded: boolean; userAgent: string } | null;
  } | null;
}

/** A stay's check-in for the team, or null when the guest never started it and sent nothing. */
export async function stayCheckin(actor: Authorized, scope: CaptureScope, today = capturesToday()): Promise<TeamCheckin | null> {
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    const stay = await resolveScope(tx, actor, scope, today);
    const [row, fiches] = await Promise.all([
      tx.onlineCheckin.findFirst({ where: { bookingId: stay.bookingId, organizationId } }),
      tx.traveler.findMany({ where: { bookingId: stay.bookingId, organizationId, submittedOnline: true }, select: { verifiedAt: true } }),
    ]);
    if (!row && fiches.length === 0) return null;
    let evidence: NonNullable<TeamCheckin["signature"]>["evidence"] = null;
    let rulesUnchanged = false;
    if (row?.signedAt && row.rulesText !== null && row.rulesHash) {
      const listing = await tx.listing.findFirstOrThrow({ where: { id: stay.listingId, organizationId }, select: { houseRules: true, guide: { select: { houseRulesTranslations: true } } } });
      const translations = (listing.guide?.houseRulesTranslations ?? {}) as Record<string, unknown>;
      const current = row.rulesLocale === "fr" ? listing.houseRules : typeof translations[row.rulesLocale ?? ""] === "string" ? (translations[row.rulesLocale!] as string) : listing.houseRules;
      rulesUnchanged = rulesStillSigned(row.rulesHash, current);
      if (actor.user.role === "ADMIN" && row.signatureEnc) {
        try {
          const e = decryptIdentity<SignatureEvidence>(row.signatureEnc, signatureContext(organizationId, stay.bookingId));
          evidence = { fullName: e.fullName, ipRecorded: !!e.ipHash, userAgent: e.userAgent };
        } catch (err) {
          if (!(err instanceof SecretDecryptError)) throw err;
          console.error(`online check-in signature of booking ${stay.bookingId} unreadable: ${err.message}`);
        }
        await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "checkin.viewed", targetType: "booking", targetId: stay.bookingId, details: { via: stay.via } });
      }
    }
    const validator = row?.validatedById ? await tx.user.findFirst({ where: { id: row.validatedById, organizationId }, select: { name: true } }) : null;
    return {
      status: checkinStatus(row),
      arrivalTime: row?.arrivalMinutes != null ? formatTimeOfDay(row.arrivalMinutes) : null,
      submittedAt: row?.submittedAt ? formatDateTime(row.submittedAt) : null,
      validatedAt: row?.validatedAt ? formatDateTime(row.validatedAt) : null,
      validatedBy: validator?.name ?? null,
      pendingFiches: fiches.filter((f) => !f.verifiedAt).length,
      onlineFiches: fiches.length,
      signature:
        row?.signedAt && row.rulesHash && row.rulesText !== null
          ? { signedAt: formatDateTime(row.signedAt), rulesLocale: row.rulesLocale ?? "fr", rulesHash: row.rulesHash, rulesText: row.rulesText, rulesUnchanged, evidence }
          : null,
    };
  });
}

/**
 * « Valider l'enregistrement »: the team has checked the documents (at check-in or from the photos) and corrected what
 * needed it. The guest's fiches become verified (declarable, exportable), the check-in is locked for the guest.
 * Allowed before the guest has sent it (the team finishes it with them on arrival); refused with nothing to validate.
 */
export async function validateCheckin(actor: Authorized, scope: CaptureScope, today = capturesToday()): Promise<{ verified: number }> {
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    const stay = await resolveScope(tx, actor, scope, today);
    assertWritable(stay);
    await lockBooking(tx, organizationId, stay.bookingId);
    const row = await tx.onlineCheckin.findFirst({ where: { bookingId: stay.bookingId, organizationId }, select: { validatedAt: true } });
    if (row?.validatedAt) throw new AppError(409, "ALREADY_VALIDATED", "Cet enregistrement en ligne est déjà validé.");
    const now = new Date();
    const r = await tx.traveler.updateMany({ where: { bookingId: stay.bookingId, organizationId, submittedOnline: true, verifiedAt: null }, data: { verifiedAt: now, verifiedById: actor.user.id } });
    if (!row && r.count === 0) throw new AppError(422, "NOTHING_TO_VALIDATE", "Aucun enregistrement en ligne pour ce séjour.");
    if (row) await tx.onlineCheckin.update({ where: { bookingId: stay.bookingId }, data: { validatedAt: now, validatedById: actor.user.id } });
    else await tx.onlineCheckin.create({ data: { bookingId: stay.bookingId, organizationId, locale: "fr", validatedAt: now, validatedById: actor.user.id } });
    await recordAudit(tx, {
      organizationId,
      actorId: actor.user.id,
      action: "checkin.validated",
      targetType: "booking",
      targetId: stay.bookingId,
      details: { travelers: r.count, via: stay.via, ...(stay.taskId && { taskId: stay.taskId }) },
    });
    return { verified: r.count };
  });
}

/** The check-in status of each stay (no personal data): booking id → status; stays without a row are NOT_STARTED. */
export async function checkinStatuses(organizationId: string, bookingIds: readonly string[]): Promise<Map<string, CheckinStatus>> {
  const rows = bookingIds.length ? await db.onlineCheckin.findMany({ where: { organizationId, bookingId: { in: [...bookingIds] } }, select: { bookingId: true, submittedAt: true, validatedAt: true } }) : [];
  const out = new Map<string, CheckinStatus>(bookingIds.map((id) => [id, "NOT_STARTED"]));
  for (const r of rows) out.set(r.bookingId, checkinStatus(r));
  return out;
}

export interface CheckinToReview {
  bookingId: string;
  listingTitle: string;
  guestName: string | null;
  checkIn: string;
  status: CheckinStatus;
  arrivalTime: string | null;
  pendingFiches: number;
}

/**
 * Déclarations' list « Enregistrements en ligne à vérifier »: the confirmed stays not over yet (from yesterday's
 * arrivals) whose check-in was sent and not validated, or which hold fiches received online not verified yet.
 */
export async function checkinsToReview(organizationId: string, today = capturesToday(), take = 50): Promise<{ count: number; items: CheckinToReview[] }> {
  const where = {
    organizationId,
    status: "CONFIRMED" as const,
    source: { not: "OWNER" as const },
    checkOut: { gte: addDays(today, -1) },
    OR: [{ onlineCheckin: { submittedAt: { not: null }, validatedAt: null } }, { travelers: { some: { submittedOnline: true, verifiedAt: null } } }],
  };
  const [count, rows] = await Promise.all([
    db.booking.count({ where }),
    db.booking.findMany({
      where,
      select: {
        id: true,
        checkIn: true,
        guestName: true,
        guest: { select: { name: true } },
        listing: { select: { title: true } },
        onlineCheckin: { select: { submittedAt: true, validatedAt: true, arrivalMinutes: true } },
        _count: { select: { travelers: { where: { submittedOnline: true, verifiedAt: null } } } },
      },
      orderBy: [{ checkIn: "asc" }, { id: "asc" }],
      take,
    }),
  ]);
  return {
    count,
    items: rows.map((r) => ({
      bookingId: r.id,
      listingTitle: r.listing.title,
      guestName: r.guestName ?? r.guest?.name ?? null,
      checkIn: r.checkIn.toISOString().slice(0, 10),
      status: checkinStatus(r.onlineCheckin),
      arrivalTime: r.onlineCheckin?.arrivalMinutes != null ? formatTimeOfDay(r.onlineCheckin.arrivalMinutes) : null,
      pendingFiches: r._count.travelers,
    })),
  };
}

/** The booking page's line (no personal data, nothing decrypted): status, arrival time, fiches to check. */
export async function checkinSummary(organizationId: string, bookingId: string): Promise<{ status: CheckinStatus; arrivalTime: string | null; pendingFiches: number }> {
  const [row, pending] = await Promise.all([
    db.onlineCheckin.findFirst({ where: { organizationId, bookingId }, select: { submittedAt: true, validatedAt: true, arrivalMinutes: true } }),
    db.traveler.count({ where: { organizationId, bookingId, submittedOnline: true, verifiedAt: null } }),
  ]);
  return { status: checkinStatus(row), arrivalTime: row?.arrivalMinutes != null ? formatTimeOfDay(row.arrivalMinutes) : null, pendingFiches: pending };
}
