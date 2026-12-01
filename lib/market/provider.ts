import { MARKET_BOUNDS, type MarketObservationInput } from "./types";

/**
 * Where market observations come from, behind one interface so that a paid source can be plugged in later without
 * touching the callers (CLAUDE.md: provider-agnostic adapters). Today: the CSV import (lib/market/csv.ts, typed in by
 * the team from a source they are allowed to use) and an HTTP provider that stays DISABLED until the associés choose
 * and pay for a source (it is a transfer of data out of Sigma's systems only in the other direction: we send a
 * neighbourhood and dates, never personal data). No scraping of Airbnb, Booking.com or any website, ever.
 */

export interface MarketFetchQuery {
  neighbourhoods: readonly string[];
  /** yyyy-MM-dd, first and last night included. */
  from: string;
  to: string;
}

export interface MarketProvider {
  /** "csv", "http:<name>"… — the observations' source column. */
  readonly name: string;
  readonly enabled: boolean;
  fetch(q: MarketFetchQuery): Promise<MarketObservationInput[]>;
}

export class MarketProviderDisabled extends Error {
  constructor() {
    super("Aucun fournisseur de données de marché n'est branché.");
  }
}

/** The default: nothing configured, nothing fetched. */
export class DisabledMarketProvider implements MarketProvider {
  readonly name = "none";
  readonly enabled = false;
  async fetch(): Promise<MarketObservationInput[]> {
    throw new MarketProviderDisabled();
  }
}

/** Validates one observation a provider returned (same bounds as the CSV); null when unusable. */
export function checkObservation(x: unknown): MarketObservationInput | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const ok =
    typeof o.ref === "string" &&
    o.ref.length >= MARKET_BOUNDS.ref[0] &&
    o.ref.length <= MARKET_BOUNDS.ref[1] &&
    typeof o.neighbourhood === "string" &&
    /^[a-z0-9-]{1,80}$/.test(o.neighbourhood) &&
    Number.isInteger(o.bedrooms) &&
    (o.bedrooms as number) >= MARKET_BOUNDS.bedrooms[0] &&
    (o.bedrooms as number) <= MARKET_BOUNDS.bedrooms[1] &&
    typeof o.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(o.date) &&
    Number.isInteger(o.priceCents) &&
    (o.priceCents as number) >= MARKET_BOUNDS.priceCents[0] &&
    (o.priceCents as number) <= MARKET_BOUNDS.priceCents[1] &&
    typeof o.occupied === "boolean";
  return ok ? { ref: o.ref as string, neighbourhood: o.neighbourhood as string, bedrooms: o.bedrooms as number, date: o.date as string, priceCents: o.priceCents as number, occupied: o.occupied as boolean } : null;
}

/**
 * A future paid source answering GET <url>?neighbourhood=a,b&from=yyyy-MM-dd&to=yyyy-MM-dd with a JSON array of
 * observations ({ ref, neighbourhood, bedrooms, date, priceCents, occupied }), the key as a Bearer token. Disabled
 * unless MARKET_PROVIDER=http and MARKET_HTTP_URL (https) are set; MARKET_HTTP_NAME names it.
 */
export class HttpMarketProvider implements MarketProvider {
  readonly enabled = true;
  readonly name: string;
  constructor(
    private readonly url: string,
    private readonly apiKey: string | undefined,
    name: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.name = `http:${name}`.slice(0, 80);
  }

  async fetch(q: MarketFetchQuery): Promise<MarketObservationInput[]> {
    const u = new URL(this.url);
    u.searchParams.set("neighbourhood", q.neighbourhoods.join(","));
    u.searchParams.set("from", q.from);
    u.searchParams.set("to", q.to);
    const res = await this.fetchImpl(u, { headers: { Accept: "application/json", ...(this.apiKey && { Authorization: `Bearer ${this.apiKey}` }) }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`market provider: HTTP ${res.status}`);
    const body = (await res.json()) as unknown;
    if (!Array.isArray(body)) throw new Error("market provider: a JSON array was expected");
    return body.flatMap((x) => {
      const o = checkObservation(x);
      return o ? [o] : [];
    });
  }
}

export function marketProviderFromEnv(env: Record<string, string | undefined> = process.env): MarketProvider {
  if (env.MARKET_PROVIDER !== "http" || !env.MARKET_HTTP_URL?.startsWith("https://")) return new DisabledMarketProvider();
  return new HttpMarketProvider(env.MARKET_HTTP_URL, env.MARKET_HTTP_KEY, env.MARKET_HTTP_NAME || "source");
}
