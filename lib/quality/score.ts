/**
 * A home's quality score (Lot 11), pure: 0–100 from four components over the last QUALITY_WINDOW_DAYS days, each a
 * sub-score 0–100, or null without data (its weight then goes to the others):
 * - reviews (weight 40): the average rating (1–5 stars) → (avg − 1) / 4 × 100;
 * - problems (weight 25): breakdown reports — 100 − 15 per report, an urgent or high one counting double, floor 0;
 * - cleaning (weight 20): share of the past cleanings done on time (completed before the end of their window);
 * - inspections (weight 15): share of the inspected rooms found conform.
 * score = round(Σ weight × sub-score / Σ weights of the components that have data); null when none has data.
 * The alert (shouldAlert) fires when the score falls below the organization's threshold (and wasn't already below),
 * or drops by at least `dropPoints` since the previous score.
 */

export const QUALITY_WINDOW_DAYS = 90;
export const QUALITY_WEIGHTS = { reviews: 40, problems: 25, cleaning: 20, inspections: 15 } as const;
export const PROBLEM_PENALTY = 15;

export interface QualityInput {
  /** Ratings of the window's reviews, 1–5. */
  ratings: readonly number[];
  /** Breakdown reports of the window (cancelled ones excluded), with their priority. */
  tickets: readonly { priority: "LOW" | "NORMAL" | "HIGH" | "URGENT" }[];
  /** The window's past cleanings: on time or not. */
  cleanings: readonly { onTime: boolean }[];
  /** Rooms checked by the window's finished inspections. */
  inspectedRooms: number;
  conformRooms: number;
  /** Whether the home had any stay in the window (no stay: no ticket counts against it, problems = null). */
  hadStays: boolean;
}

export interface QualityComponents {
  reviews: number | null;
  problems: number | null;
  cleaning: number | null;
  inspections: number | null;
  counts: { reviews: number; tickets: number; cleanings: number; lateCleanings: number; inspectedRooms: number };
}

export interface QualityResult {
  score: number | null;
  components: QualityComponents;
}

const clamp = (n: number) => Math.min(100, Math.max(0, n));

export function computeQualityScore(input: QualityInput): QualityResult {
  const ratings = input.ratings.filter((r) => Number.isFinite(r) && r >= 1 && r <= 5);
  const reviews = ratings.length ? clamp(((ratings.reduce((s, r) => s + r, 0) / ratings.length - 1) / 4) * 100) : null;
  const weight = input.tickets.reduce((s, t) => s + (t.priority === "URGENT" || t.priority === "HIGH" ? 2 : 1), 0);
  const problems = input.hadStays || input.tickets.length ? clamp(100 - PROBLEM_PENALTY * weight) : null;
  const late = input.cleanings.filter((c) => !c.onTime).length;
  const cleaning = input.cleanings.length ? clamp(((input.cleanings.length - late) / input.cleanings.length) * 100) : null;
  if (input.conformRooms < 0 || input.conformRooms > input.inspectedRooms) throw new RangeError("conform rooms out of range");
  const inspections = input.inspectedRooms > 0 ? clamp((input.conformRooms / input.inspectedRooms) * 100) : null;
  const components: QualityComponents = {
    reviews,
    problems,
    cleaning,
    inspections,
    counts: { reviews: ratings.length, tickets: input.tickets.length, cleanings: input.cleanings.length, lateCleanings: late, inspectedRooms: input.inspectedRooms },
  };
  let total = 0;
  let weights = 0;
  for (const k of ["reviews", "problems", "cleaning", "inspections"] as const) {
    const v = components[k];
    if (v === null) continue;
    total += QUALITY_WEIGHTS[k] * v;
    weights += QUALITY_WEIGHTS[k];
  }
  return { score: weights ? Math.round(total / weights) : null, components };
}

export interface AlertRule {
  /** Alert below this score (0–100). */
  below: number;
  /** Alert on a drop of at least this many points. */
  dropPoints: number;
}

export type AlertReason = "BELOW_THRESHOLD" | "DROP" | null;

export function shouldAlert(previous: number | null, current: number | null, rule: AlertRule): AlertReason {
  if (current === null) return null;
  if (previous !== null && previous - current >= rule.dropPoints) return "DROP";
  if (current < rule.below && (previous === null || previous >= rule.below)) return "BELOW_THRESHOLD";
  return null;
}

/** A cleaning task is on time when it was completed before the end of its window. */
export function cleaningOnTime(t: { endsAt: Date; completedAt: Date | null }): boolean {
  return t.completedAt !== null && t.completedAt.getTime() <= t.endsAt.getTime();
}
