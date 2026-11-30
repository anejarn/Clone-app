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

/**
 * « Offre de lancement » (offre propriétaires fondateurs): an introductory commission typed on a mandate — a rate and
 * the last day it applies (included) —, then the mandate's normal commission. Nothing is hard-coded: both values are
 * typed per mandate. The split applies it by date (lib/finance/split.ts): night by night when a stay's revenue is
 * shared between months by nights, by the departure date when it is attached to the month of the departure.
 */
export interface MandateIntro {
  /** Basis points, 0–10000, at most the mandate's commission. */
  commissionBps: number;
  /** yyyy-MM-dd, the last day at the introductory rate; not before the mandate's start. */
  endsOn: string;
}

export type IntroProblem = "INCOMPLETE" | "RATE" | "ABOVE_NORMAL" | "DATE" | "BEFORE_START";

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (iso: string) => ISO_DAY.test(iso) && !Number.isNaN(Date.parse(`${iso}T00:00:00Z`)) && new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso;

/** What is wrong with an introductory offer for a mandate at `commissionBps` starting on `startsOn`, or null. */
export function introProblem(intro: { commissionBps: number | null; endsOn: string | null }, commissionBps: number, startsOn: string): IntroProblem | null {
  if (intro.commissionBps === null || !intro.endsOn) return "INCOMPLETE";
  if (!Number.isInteger(intro.commissionBps) || intro.commissionBps < 0 || intro.commissionBps > 10_000) return "RATE";
  if (intro.commissionBps > commissionBps) return "ABOVE_NORMAL";
  if (!realDay(intro.endsOn)) return "DATE";
  if (intro.endsOn < startsOn) return "BEFORE_START";
  return null;
}

/** The commission in force on `day` (yyyy-MM-dd): the introductory rate up to its last day included, then the normal one. */
export function commissionBpsOn(day: string, commissionBps: number, intro: MandateIntro | null): number {
  return intro && day <= intro.endsOn ? intro.commissionBps : commissionBps;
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
