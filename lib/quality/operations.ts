import { addIsoDays } from "./mandate";

/**
 * Stocks, preventive maintenance and inspections (Lot 11), pure rules.
 */

/** A consumable is « à réapprovisionner » at or below its minimum. */
export function needsRestock(i: { quantity: number; minQuantity: number }): boolean {
  return i.quantity <= i.minQuantity;
}

/** The day a maintenance plan's task is created: lead days before it is due. */
export function maintenanceOpensOn(nextDueOn: string, leadDays: number): string {
  return addIsoDays(nextDueOn, -leadDays);
}

export function maintenanceDue(plan: { nextDueOn: string; leadDays: number; active: boolean; openTaskId: string | null }, today: string): boolean {
  return plan.active && plan.openTaskId === null && maintenanceOpensOn(plan.nextDueOn, plan.leadDays) <= today;
}

/** After the task is done on `doneOn`: the next due date (interval from the day it was done). */
export function nextMaintenanceDate(doneOn: string, intervalDays: number): string {
  if (!Number.isInteger(intervalDays) || intervalDays < 1) throw new RangeError(`not an interval: ${intervalDays}`);
  return addIsoDays(doneOn, intervalDays);
}

/** A cancelled maintenance task skips that occurrence: the next one is an interval after the date that was due. */
export function skippedMaintenanceDate(nextDueOn: string, intervalDays: number, today: string): string {
  let d = addIsoDays(nextDueOn, intervalDays);
  while (d < today) d = addIsoDays(d, intervalDays);
  return d;
}

export interface InspectionCheckState {
  roomName: string;
  hasPhoto: boolean;
  conforms: boolean | null;
}

/** What still keeps an inspection from being finished: rooms without photo or without verdict. */
export function inspectionBlockers(checks: readonly InspectionCheckState[]): string[] {
  return checks.filter((c) => !c.hasPhoto || c.conforms === null).map((c) => c.roomName);
}

/** % of rooms conform (rounded); null without rooms. */
export function inspectionScore(checks: readonly { conforms: boolean | null }[]): number | null {
  if (!checks.length) return null;
  return Math.round((checks.filter((c) => c.conforms === true).length / checks.length) * 100);
}

/**
 * The random spot-check (contrôle aléatoire): one of the homes cleaned in the last days, drawn with `random` in [0, 1).
 * Homes inspected most recently are left out when others are available.
 */
export function drawSpotCheck<T extends { listingId: string; lastInspectedAt: string | null }>(candidates: readonly T[], random: number): T | null {
  if (!candidates.length) return null;
  const never = candidates.filter((c) => c.lastInspectedAt === null);
  const pool = never.length ? never : [...candidates].sort((a, b) => (a.lastInspectedAt! < b.lastInspectedAt! ? -1 : 1)).slice(0, Math.max(1, Math.ceil(candidates.length / 2)));
  return pool[Math.min(pool.length - 1, Math.floor(random * pool.length))];
}
