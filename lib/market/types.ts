/**
 * Market data (V2-4), provider-agnostic: observations of comparable homes (not the organization's own), from a CSV
 * file the team imports or, later, from a paid source behind MarketProvider (lib/market/provider.ts). Never scraped
 * from Airbnb, Booking.com or any other site. Pure types, shared by the parsers, the statistics and the server.
 */

/** One comparable home on one night. Amounts in centimes of MAD, dates yyyy-MM-dd. */
export interface MarketObservationInput {
  /** The comparable's identifier within its source (stable between imports). */
  ref: string;
  /** A neighbourhood slug (lib/neighbourhoods.ts slugs; anything else is kept as typed, slugified). */
  neighbourhood: string;
  bedrooms: number;
  date: string;
  priceCents: number;
  occupied: boolean;
}

/** Bounds of an observation (the database's market_observations_check). */
export const MARKET_BOUNDS = {
  bedrooms: [0, 50],
  priceCents: [100, 100_000_000],
  neighbourhood: [1, 80],
  ref: [1, 200],
} as const;
