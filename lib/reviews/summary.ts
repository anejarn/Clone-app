import type { ReviewSource } from "../generated/prisma/enums";
import { summarizeReviews, type ReviewSummary } from "../dashboard/metrics";
import { REVIEW_SOURCES } from "./labels";

/**
 * The dashboard's reviews by source (Lot 9b), pure: groups (rating, source, count) → the whole summary and one per
 * source that has reviews, in REVIEW_SOURCES order. Integer hundredths for the averages (lib/dashboard/metrics.ts).
 */
export function summarizeBySource(groups: readonly { rating: number; source: ReviewSource; count: number }[]): { all: ReviewSummary; bySource: ({ source: ReviewSource } & ReviewSummary)[] } {
  const all = summarizeReviews(groups);
  const bySource = REVIEW_SOURCES.map((source) => ({ source, ...summarizeReviews(groups.filter((g) => g.source === source)) })).filter((s) => s.count > 0);
  return { all, bySource };
}
