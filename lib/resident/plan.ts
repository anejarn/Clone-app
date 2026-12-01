/**
 * Services aux résidents (V2-6), remote monitoring (« suivi à distance », for residents living abroad): when a plan's
 * next visit is due. Pure; days are yyyy-MM-dd (UTC midnights stand for local days).
 *
 * A plan of n visits a month has a visit every round(30 / n) days (n = 1 → 30 days, 2 → 15, 4 → 8). The next visit is due `interval` days after the last one (planned or done), or on
 * the plan's first day; a visit is created when it is due within `horizonDays` (default 7: the team sees a week ahead),
 * never twice while one is still open, never after the plan ended.
 */

export const DAY_MS = 86_400_000;

export function visitIntervalDays(visitsPerMonth: number): number {
  if (!Number.isSafeInteger(visitsPerMonth) || visitsPerMonth < 1 || visitsPerMonth > 8) throw new RangeError(`visits per month: ${visitsPerMonth}`);
  return Math.max(1, Math.round(30 / visitsPerMonth));
}

export const addDaysIso = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

export interface PlanState {
  startsOn: string;
  endedOn: string | null;
  visitsPerMonth: number;
  /** The latest visit's day (any status but cancelled), or null. */
  lastVisitOn: string | null;
  /** A visit not done nor cancelled exists. */
  openVisit: boolean;
}

/** The day of the next visit to create now, or null (nothing due, one open, plan ended). */
export function nextVisitDay(p: PlanState, today: string, horizonDays = 7): string | null {
  if (p.openVisit) return null;
  const due = p.lastVisitOn ? addDaysIso(p.lastVisitOn, visitIntervalDays(p.visitsPerMonth)) : p.startsOn;
  const day = due < today ? today : due;
  if (p.endedOn && day > p.endedOn) return null;
  if (day > addDaysIso(today, horizonDays)) return null;
  return day;
}
