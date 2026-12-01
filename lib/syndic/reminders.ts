/**
 * Relances (V2-5): which reminder a copropriétaire is due, from their overdue calls and the copropriété's delays (days
 * after the due date, one per level, increasing — parameters « à faire valider par un juriste »). Pure.
 *
 * Rule: take the oldest call still unpaid past its due date (D). The level reached is the highest i such that
 * today − D ≥ delays[i−1]. A reminder of that level (or a higher one) already sent about the same D → nothing; else one
 * reminder at the level reached (levels skipped while nobody sent them are not sent one by one). Once that call is
 * paid, the next oldest unpaid call starts its own levels. The amount is everything overdue at that date.
 */

export interface OverdueItem {
  /** yyyy-MM-dd */
  dueDate: string;
  outstandingCents: number;
}

export interface SentReminder {
  level: number;
  /** yyyy-MM-dd: the oldest due date the reminder was about. */
  oldestDueDate: string;
}

export interface ReminderDue {
  level: number;
  oldestDueDate: string;
  amountDueCents: number;
  daysLate: number;
}

const DAY = 86_400_000;

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / DAY);
}

/** Delays must be positive whole days, strictly increasing, 1 to 5 levels. */
export function validDelays(delays: readonly number[]): boolean {
  if (delays.length < 1 || delays.length > 5) return false;
  return delays.every((d, i) => Number.isSafeInteger(d) && d >= 0 && d <= 3650 && (i === 0 || d > delays[i - 1]));
}

export function reminderDue(items: readonly OverdueItem[], delays: readonly number[], sent: readonly SentReminder[], today: string): ReminderDue | null {
  if (!validDelays(delays)) throw new RangeError(`invalid reminder delays: ${delays.join(",")}`);
  const overdue = items.filter((i) => i.outstandingCents > 0 && today > i.dueDate);
  if (overdue.length === 0) return null;
  const oldest = overdue.reduce((m, i) => (i.dueDate < m ? i.dueDate : m), overdue[0].dueDate);
  const late = daysBetween(oldest, today);
  let level = 0;
  delays.forEach((d, i) => {
    if (late >= d) level = i + 1;
  });
  if (level === 0) return null;
  if (sent.some((s) => s.oldestDueDate === oldest && s.level >= level)) return null;
  return { level, oldestDueDate: oldest, amountDueCents: overdue.reduce((s, i) => s + i.outstandingCents, 0), daysLate: late };
}
