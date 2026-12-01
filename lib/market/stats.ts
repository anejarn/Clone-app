import { addNights } from "@/lib/pricing/engine";
import type { MarketObservationInput } from "./types";

/**
 * Market statistics (V2-4), pure: the median price and the occupancy of the comparable homes of a neighbourhood with
 * the same number of bedrooms, around a night. Centimes of MAD, basis points, yyyy-MM-dd.
 */

export type MarketObservation = Pick<MarketObservationInput, "neighbourhood" | "bedrooms" | "date" | "priceCents" | "occupied">;

export interface MarketStats {
  /** Observations counted. */
  samples: number;
  /** Median of their prices (every observation, booked or not), rounded half up to the centime; null without any. */
  medianCents: number | null;
  /** Booked observations / observations, basis points (rounded half up); null without any. */
  occupancyBps: number | null;
}

/** Median of integer amounts: the middle one, or the mean of the two middle ones rounded half up. */
export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  if (s.length % 2) return s[mid];
  return Math.floor((s[mid - 1] + s[mid] + 1) / 2);
}

export function statsOf(obs: readonly MarketObservation[]): MarketStats {
  if (!obs.length) return { samples: 0, medianCents: null, occupancyBps: null };
  const booked = obs.filter((o) => o.occupied).length;
  return { samples: obs.length, medianCents: median(obs.map((o) => o.priceCents)), occupancyBps: Math.floor((booked * 20_000 + obs.length) / (2 * obs.length)) };
}

export interface MarketQuery {
  neighbourhood: string;
  bedrooms: number;
  night: string;
  /** Observations from night − windowDays to night + windowDays (included). */
  windowDays: number;
}

/** The comparable observations of a query: same neighbourhood and bedrooms, within the window. */
export function comparables(obs: readonly MarketObservation[], q: MarketQuery): MarketObservation[] {
  const from = addNights(q.night, -q.windowDays);
  const to = addNights(q.night, q.windowDays);
  return obs.filter((o) => o.neighbourhood === q.neighbourhood && o.bedrooms === q.bedrooms && o.date >= from && o.date <= to);
}

export function marketStats(obs: readonly MarketObservation[], q: MarketQuery): MarketStats {
  return statsOf(comparables(obs, q));
}

export interface MarketSummaryRow {
  neighbourhood: string;
  bedrooms: number;
  /** yyyy-MM. */
  month: string;
  stats: MarketStats;
}

/** The observations by neighbourhood, bedrooms and month (the market page's table), sorted. */
export function marketSummary(obs: readonly MarketObservation[]): MarketSummaryRow[] {
  const groups = new Map<string, MarketObservation[]>();
  for (const o of obs) {
    const k = `${o.neighbourhood}|${o.bedrooms}|${o.date.slice(0, 7)}`;
    const g = groups.get(k);
    if (g) g.push(o);
    else groups.set(k, [o]);
  }
  return [...groups.entries()]
    .map(([k, g]) => {
      const [neighbourhood, bedrooms, month] = k.split("|");
      return { neighbourhood, bedrooms: Number(bedrooms), month, stats: statsOf(g) };
    })
    .sort((a, b) => a.neighbourhood.localeCompare(b.neighbourhood) || a.bedrooms - b.bedrooms || a.month.localeCompare(b.month));
}
