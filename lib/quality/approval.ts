/**
 * The owner's approval of an expense (Lot 11), pure. An expense needs it when it costs the owner — rebilled to them —
 * and its amount is above the threshold in force for that owner: the one the owner set
 * (OwnerSettings.expenseApprovalThresholdCents), else the organization's default
 * (Organization.expenseApprovalDefaultCents, Qualité → Paramètres), else none (never asked). An expense the owner paid
 * themselves, or that Sigma bears, never needs it.
 */

/**
 * The threshold in force for an owner, in centimes: the owner's own value wins (0 included: asked for everything);
 * an owner who set none (no settings, or an empty threshold) gets the organization's default; null = never asked.
 */
export function approvalThreshold(ownerThresholdCents: number | null | undefined, organizationDefaultCents: number | null | undefined): number | null {
  return ownerThresholdCents ?? organizationDefaultCents ?? null;
}

export type ApprovalStatus = "NOT_REQUIRED" | "PENDING" | "APPROVED" | "REFUSED";

export function needsOwnerApproval(e: { rebillToOwner: boolean; amountCents: number }, thresholdCents: number | null): boolean {
  return e.rebillToOwner && thresholdCents !== null && e.amountCents > thresholdCents;
}

export type ValidationGate = { ok: true } | { ok: false; ask: boolean; code: "APPROVAL_PENDING" | "APPROVAL_REFUSED" | "APPROVAL_REQUIRED"; message: string };

/**
 * Whether a draft may be validated now. ask = the validation should put it « en attente du propriétaire » instead.
 */
export function validationGate(e: { rebillToOwner: boolean; amountCents: number; approvalStatus: ApprovalStatus }, thresholdCents: number | null): ValidationGate {
  if (e.approvalStatus === "APPROVED") return { ok: true };
  if (e.approvalStatus === "PENDING") return { ok: false, ask: false, code: "APPROVAL_PENDING", message: "Cette dépense attend la validation du propriétaire." };
  if (e.approvalStatus === "REFUSED") return { ok: false, ask: false, code: "APPROVAL_REFUSED", message: "Le propriétaire a refusé cette dépense : modifiez-la (il sera de nouveau consulté) ou supprimez-la." };
  if (!needsOwnerApproval(e, thresholdCents)) return { ok: true };
  return { ok: false, ask: true, code: "APPROVAL_REQUIRED", message: "Au-dessus du seuil de validation du propriétaire : envoyée pour sa validation." };
}

export const APPROVAL_LABEL: Record<ApprovalStatus, string> = {
  NOT_REQUIRED: "",
  PENDING: "En attente du propriétaire",
  APPROVED: "Validée par le propriétaire",
  REFUSED: "Refusée par le propriétaire",
};
