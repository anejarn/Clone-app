import "server-only";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";

/**
 * The organization's Lot 11 parameters (Qualité → Paramètres, associés): the default commission of each mandate type,
 * the notice of a termination, the quality alert's threshold and drop, the default threshold of the owner's approval
 * of rebilled expenses (lib/quality/approval.ts). Never hard-coded elsewhere (V3: one value per
 * organization). Audited (from → to).
 */

export interface QualitySettings {
  defaultCommissionBps: number;
  remoteCommissionBps: number;
  mandateNoticeDays: number;
  qualityAlertBelow: number;
  qualityDropPoints: number;
  /** Centimes; null = no default (an owner without a threshold of their own is never asked); absent = unchanged. */
  expenseApprovalDefaultCents?: number | null;
}

const SELECT = { defaultCommissionBps: true, remoteCommissionBps: true, mandateNoticeDays: true, qualityAlertBelow: true, qualityDropPoints: true, expenseApprovalDefaultCents: true } as const;

/** The parameters, with how the organization attaches a stay's revenue to months (read-only here: Finances → Paramètres). */
export async function qualitySettings(organizationId: string): Promise<Required<QualitySettings> & { financeAllocation: "NIGHTS" | "CHECKOUT" }> {
  return db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { ...SELECT, financeAllocation: true } });
}

export async function saveQualitySettings(actor: Authorized, s: QualitySettings): Promise<void> {
  const bps = (n: number) => Number.isInteger(n) && n >= 0 && n <= 10_000;
  if (!bps(s.defaultCommissionBps) || !bps(s.remoteCommissionBps)) throw new AppError(422, "INVALID_COMMISSION", "Commission entre 0 et 100 %.");
  if (!Number.isInteger(s.mandateNoticeDays) || s.mandateNoticeDays < 0 || s.mandateNoticeDays > 180) throw new AppError(422, "INVALID_NOTICE", "Préavis : 0 à 180 jours.");
  if (!Number.isInteger(s.qualityAlertBelow) || s.qualityAlertBelow < 0 || s.qualityAlertBelow > 100) throw new AppError(422, "INVALID_THRESHOLD", "Seuil d'alerte : 0 à 100.");
  if (!Number.isInteger(s.qualityDropPoints) || s.qualityDropPoints < 1 || s.qualityDropPoints > 100) throw new AppError(422, "INVALID_DROP", "Baisse : 1 à 100 points.");
  const a = s.expenseApprovalDefaultCents;
  if (a !== undefined && a !== null && (!Number.isSafeInteger(a) || a < 0 || a > 100_000_000)) throw new AppError(422, "INVALID_APPROVAL_DEFAULT", "Seuil de validation invalide.");
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    const before = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: SELECT });
    await tx.organization.update({ where: { id: organizationId }, data: s });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "organization.quality_settings_updated", targetType: "organization", targetId: organizationId, details: { from: { ...before }, to: { ...s } } });
  });
}
