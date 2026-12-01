import type { MarketStats } from "./stats";

/**
 * The market signal of the price suggestions (V2-4), pure. The organization's weight (revenue_settings
 * .marketWeightBps) pulls a night's price toward the comparable homes' median: price + (median − price) × weight.
 * 0 = no effect, 10 000 = the median itself. Only with at least minSamples comparables. Floor and ceiling still apply
 * after it (lib/revenue/rules.ts suggestNight).
 */

export interface MarketSignalParams {
  weightBps: number;
  minSamples: number;
  windowDays: number;
}

export const DEFAULT_MARKET_SIGNAL: MarketSignalParams = { weightBps: 0, minSamples: 3, windowDays: 3 };

export const MARKET_SIGNAL_BOUNDS: Record<keyof MarketSignalParams, [number, number]> = {
  weightBps: [0, 10_000],
  minSamples: [1, 1_000],
  windowDays: [0, 30],
};

export function marketSignalErrors(p: MarketSignalParams): (keyof MarketSignalParams)[] {
  return (Object.keys(MARKET_SIGNAL_BOUNDS) as (keyof MarketSignalParams)[]).filter((k) => {
    const v = p[k];
    const [min, max] = MARKET_SIGNAL_BOUNDS[k];
    return !Number.isInteger(v) || v < min || v > max;
  });
}

/** What the suggestion engine receives for a night: the median, the occupancy and how strongly to follow them. */
export interface MarketSignal {
  medianCents: number;
  occupancyBps: number;
  samples: number;
  weightBps: number;
}

/** The signal of a night, or null when it is off (weight 0) or there are too few comparables. */
export function marketSignal(stats: MarketStats, p: MarketSignalParams): MarketSignal | null {
  if (p.weightBps <= 0 || stats.samples < p.minSamples || stats.medianCents === null || stats.occupancyBps === null) return null;
  return { medianCents: stats.medianCents, occupancyBps: stats.occupancyBps, samples: stats.samples, weightBps: p.weightBps };
}

/** The centimes the signal adds to `priceCents` (signed), rounded half up toward +∞. */
export function marketPull(priceCents: number, s: MarketSignal): number {
  const num = (s.medianCents - priceCents) * s.weightBps;
  return Math.floor((2 * num + 10_000) / 20_000);
}
