/**
 * The status of a stay's online check-in (Lot 9a), pure, as the team sees it on the booking's page, in Déclarations
 * and on the welcome task: not started (the guest never saved anything), in progress (fiches or an arrival time saved,
 * not sent), received (sent by the guest, to be checked by the team), validated (checked by the team: the guest can't
 * change anything any more, the fiches count as the team's).
 */

export const CHECKIN_STATUSES = ["NOT_STARTED", "IN_PROGRESS", "SUBMITTED", "VALIDATED"] as const;
export type CheckinStatus = (typeof CHECKIN_STATUSES)[number];

export const CHECKIN_STATUS_LABEL: Record<CheckinStatus, string> = {
  NOT_STARTED: "Non commencé",
  IN_PROGRESS: "En cours",
  SUBMITTED: "Reçu — à vérifier",
  VALIDATED: "Validé",
};

export const CHECKIN_STATUS_BADGE: Record<CheckinStatus, string> = {
  NOT_STARTED: "bg-surface-2 text-ink-muted",
  IN_PROGRESS: "bg-surface-3 text-ink",
  SUBMITTED: "bg-[#fff4e5] text-[#8a4b00]",
  VALIDATED: "bg-[#e6f4e7] text-[#0b5e0f]",
};

export function checkinStatus(row: { submittedAt: Date | string | null; validatedAt: Date | string | null } | null | undefined): CheckinStatus {
  if (!row) return "NOT_STARTED";
  if (row.validatedAt) return "VALIDATED";
  if (row.submittedAt) return "SUBMITTED";
  return "IN_PROGRESS";
}

/** A fiche sent by the guest and not yet checked by the team: never exported, never declared. */
export function pendingReview(t: { submittedOnline: boolean; verifiedAt: Date | string | null }): boolean {
  return t.submittedOnline && !t.verifiedAt;
}
