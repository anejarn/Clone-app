import type { ResidentRequestStatus, ResidentServiceKind } from "@/lib/generated/prisma/enums";

/**
 * Services aux résidents (V2-6): the life of a request. Pure.
 *
 * MAINTENANCE: NEW → QUOTED (the team sends a devis) → ACCEPTED (the resident accepts it online) or DECLINED (refuses)
 * → SCHEDULED (a day and an agent's task, or a partner) → DONE (photos, what was done). A new devis can be sent while
 * QUOTED (it supersedes the previous one) or after a refusal (DECLINED → QUOTED).
 * GAS, CLEANING, MONITORING: priced by the catalogue, SCHEDULED at once (the task is created), then DONE.
 * Any request not DONE may be CANCELLED by the team; by the resident: before the devis is accepted, or (scheduled)
 * until the organization's cancellation notice.
 */

export const OPEN_STATUSES: readonly ResidentRequestStatus[] = ["NEW", "QUOTED", "ACCEPTED", "SCHEDULED"];
export const CLOSED_STATUSES: readonly ResidentRequestStatus[] = ["DONE", "DECLINED", "CANCELLED"];

const MOVES: Record<ResidentRequestStatus, readonly ResidentRequestStatus[]> = {
  NEW: ["QUOTED", "SCHEDULED", "CANCELLED"],
  QUOTED: ["QUOTED", "ACCEPTED", "DECLINED", "CANCELLED"],
  ACCEPTED: ["SCHEDULED", "CANCELLED"],
  SCHEDULED: ["SCHEDULED", "DONE", "CANCELLED"],
  DECLINED: ["QUOTED", "CANCELLED"],
  DONE: [],
  CANCELLED: [],
};

export function canMove(from: ResidentRequestStatus, to: ResidentRequestStatus, kind: ResidentServiceKind): boolean {
  if (!MOVES[from].includes(to)) return false;
  // Only a maintenance job has a devis; the others are priced by the catalogue and scheduled from NEW.
  if (kind !== "MAINTENANCE" && (to === "QUOTED" || to === "ACCEPTED" || to === "DECLINED")) return false;
  if (kind === "MAINTENANCE" && from === "NEW" && to === "SCHEDULED") return false;
  return true;
}

/** Whether the resident may cancel the request online now (the notice is checked separately for a scheduled one). */
export function residentCanCancel(status: ResidentRequestStatus): boolean {
  return status === "NEW" || status === "QUOTED" || status === "DECLINED" || status === "ACCEPTED" || status === "SCHEDULED";
}

/** « RS-1A2B3C »: a short reference for the resident and the partner (from the id; not a sequence). */
export function residentReference(id: string): string {
  return `RS-${id.slice(-6).toUpperCase()}`;
}
