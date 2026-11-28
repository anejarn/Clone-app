import type { FeeBeneficiary } from "../finance/split";

/**
 * The two kinds of management mandate (Lot 11), pure. The commission is never written here: it comes from the
 * organization's parameters (Organization.defaultCommissionBps for « gestion complète », remoteCommissionBps for
 * « gestion à distance »), or from what the associé typed for this home. Saving a mandate copies its terms onto the
 * home (Listing.commissionBps, Listing.cleaningFeeBeneficiary), which is what the financial split reads
 * (lib/finance/split.ts): with « gestion à distance » the owner organises the cleaning, so the cleaning fees are theirs.
 */

export type MandateType = "FULL_MANAGEMENT" | "REMOTE_MANAGEMENT";
export const MANDATE_TYPES: readonly MandateType[] = ["FULL_MANAGEMENT", "REMOTE_MANAGEMENT"];

export const MANDATE_TYPE_LABEL: Record<MandateType, string> = {
  FULL_MANAGEMENT: "Gestion complète",
  REMOTE_MANAGEMENT: "Gestion à distance (ménage organisé par le propriétaire)",
};

export interface MandateOrgDefaults {
  /** « Gestion complète », basis points. */
  defaultCommissionBps: number;
  /** « Gestion à distance », basis points. */
  remoteCommissionBps: number;
}

export interface MandateTerms {
  commissionBps: number;
  /** Who keeps the cleaning fees: the owner for a remote management, else the organization's rule (null). */
  cleaningFeeBeneficiary: FeeBeneficiary | null;
}

function checkBps(bps: number): number {
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) throw new RangeError(`not a commission in basis points: ${bps}`);
  return bps;
}

/** The organization's default commission of a mandate type. */
export function defaultCommissionBps(type: MandateType, org: MandateOrgDefaults): number {
  return checkBps(type === "REMOTE_MANAGEMENT" ? org.remoteCommissionBps : org.defaultCommissionBps);
}

/** A mandate's terms for the home: the typed commission if any, else the type's default. */
export function mandateTerms(type: MandateType, org: MandateOrgDefaults, commissionBps: number | null = null): MandateTerms {
  return {
    commissionBps: commissionBps === null ? defaultCommissionBps(type, org) : checkBps(commissionBps),
    cleaningFeeBeneficiary: type === "REMOTE_MANAGEMENT" ? "OWNER" : null,
  };
}

/** yyyy-MM-dd + n days (n ≥ 0). */
export function addIsoDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

export interface TerminationPlan {
  /** The day the mandate ends (yyyy-MM-dd): the request's day + the notice. */
  effectiveOn: string;
  /** No termination fee, ever (Lot 11). */
  feesCents: 0;
  /** With « annonces et encaissements au nom du propriétaire », the platforms' listing and its reviews stay the owner's. */
  ownerKeepsListing: boolean;
}

/** What a termination asked today by the owner means. */
export function terminationPlan(today: string, noticeDays: number, ownerNameListing: boolean): TerminationPlan {
  if (!Number.isInteger(noticeDays) || noticeDays < 0 || noticeDays > 180) throw new RangeError(`not a notice: ${noticeDays}`);
  return { effectiveOn: addIsoDays(today, noticeDays), feesCents: 0, ownerKeepsListing: ownerNameListing };
}
