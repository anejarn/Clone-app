import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";
import { AppError } from "../errors";

/**
 * Lot 9a: nothing the guest typed in the online check-in becomes final — declared to the authorities, exported, its
 * taxe de séjour closed — before a team member has validated the check-in (lib/server/checkin/team.ts). The database
 * refuses a declared guest fiche that isn't verified (travelers_verification_check); this gives the team the reason.
 */
export async function assertNoPendingReview(tx: Prisma.TransactionClient, organizationId: string, bookingId: string): Promise<void> {
  const pending = await tx.traveler.count({ where: { organizationId, bookingId, submittedOnline: true, verifiedAt: null } });
  if (pending) {
    throw new AppError(409, "CHECKIN_TO_VALIDATE", `${pending} fiche${pending > 1 ? "s" : ""} reçue${pending > 1 ? "s" : ""} en ligne à vérifier : validez d'abord l'enregistrement en ligne.`);
  }
}
