import "server-only";
import { randomUUID } from "node:crypto";
import { addNights, isoNight } from "@/lib/pricing";
import {
  DEFAULT_MARKET_SIGNAL,
  marketProviderFromEnv,
  marketSignalErrors,
  marketSummary,
  parseMarketCsv,
  type CsvLineError,
  type MarketObservationInput,
  type MarketProvider,
  type MarketSignalParams,
  type MarketSummaryRow,
} from "@/lib/market";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { marketParams } from "../revenue/plan";

/**
 * Market data (V2-4), the server side: the organization's observations of comparable homes (market_observations),
 * imported from a CSV file or fetched from the provider (lib/market/provider.ts — disabled until one is chosen), their
 * statistics, and the weight of the market signal in the price suggestions (revenue_settings). Every function takes
 * the caller's organization and only touches its rows; every write is audited. Associés only (Revenus).
 */

const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const CHUNK = 500;

async function store(organizationId: string, source: string, rows: readonly MarketObservationInput[]): Promise<{ importId: string; rows: number }> {
  const importId = randomUUID();
  await db.$transaction(
    async (tx) => {
      for (let i = 0; i < rows.length; i += CHUNK) {
        const part = rows.slice(i, i + CHUNK);
        // Same comparable and night again: replaced (delete then insert, one statement each).
        await tx.marketObservation.deleteMany({ where: { organizationId, source, OR: part.map((r) => ({ ref: r.ref, date: asDate(r.date) })) } });
        await tx.marketObservation.createMany({ data: part.map((r) => ({ organizationId, source, importId, ref: r.ref, neighbourhood: r.neighbourhood, bedrooms: r.bedrooms, date: asDate(r.date), priceCents: r.priceCents, occupied: r.occupied })) });
      }
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
  return { importId, rows: rows.length };
}

export interface CsvImportResult {
  rows: number;
  errors: CsvLineError[];
}

/** Imports a CSV file (lib/market/csv.ts). Lines with an error are skipped and reported; a bad header refuses all. */
export async function importMarketCsv(actor: Authorized, text: string): Promise<CsvImportResult> {
  const parsed = parseMarketCsv(text);
  if (!parsed.ok) {
    if (parsed.code === "HEADER") throw new AppError(422, "MARKET_HEADER", `Colonnes manquantes : ${parsed.missing?.join(", ")}.`);
    if (parsed.code === "TOO_LARGE") throw new AppError(413, "MARKET_TOO_LARGE", "Fichier trop volumineux (2 Mo et 20 000 lignes au plus).");
    throw new AppError(422, "MARKET_EMPTY", "Fichier vide.");
  }
  const { importId, rows } = await store(actor.organizationId, "csv", parsed.rows);
  await recordAudit(db, { organizationId: actor.organizationId, actorId: actor.user.id, action: "market.imported", targetType: "organization", targetId: actor.organizationId, details: { importId, rows, skipped: parsed.errors.length } });
  return { rows, errors: parsed.errors };
}

/** Fetches the next 90 days from the provider for the neighbourhoods of the organization's homes. */
export async function fetchMarket(actor: Authorized, today: string, provider: MarketProvider = marketProviderFromEnv()): Promise<{ rows: number }> {
  if (!provider.enabled) throw new AppError(409, "MARKET_PROVIDER_OFF", "Aucun fournisseur de données de marché n'est branché.");
  const places = await db.listing.findMany({ where: { organizationId: actor.organizationId, category: "HOME" }, select: { place: { select: { slug: true } } }, distinct: ["placeId"] });
  const rows = await provider.fetch({ neighbourhoods: places.map((p) => p.place.slug), from: today, to: addNights(today, 89) });
  const r = await store(actor.organizationId, provider.name, rows);
  await recordAudit(db, { organizationId: actor.organizationId, actorId: actor.user.id, action: "market.fetched", targetType: "organization", targetId: actor.organizationId, details: { importId: r.importId, rows: r.rows, source: provider.name } });
  return { rows: r.rows };
}

export async function clearMarket(actor: Authorized): Promise<{ deleted: number }> {
  const r = await db.marketObservation.deleteMany({ where: { organizationId: actor.organizationId } });
  await recordAudit(db, { organizationId: actor.organizationId, actorId: actor.user.id, action: "market.cleared", targetType: "organization", targetId: actor.organizationId, details: { deleted: r.count } });
  return { deleted: r.count };
}

export async function saveMarketSettings(actor: Authorized, p: MarketSignalParams): Promise<void> {
  if (marketSignalErrors(p).length) throw new AppError(422, "INVALID", "Paramètres du marché invalides.");
  const data = { marketWeightBps: p.weightBps, marketMinSamples: p.minSamples, marketWindowDays: p.windowDays };
  await db.$transaction(async (tx) => {
    await tx.revenueSettings.upsert({ where: { organizationId: actor.organizationId }, create: { organizationId: actor.organizationId, ...data }, update: data });
    await recordAudit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "revenue.market_settings_updated", targetType: "organization", targetId: actor.organizationId, details: { ...data } });
  });
}

export interface MarketOverview {
  params: MarketSignalParams;
  total: number;
  rows: MarketSummaryRow[];
  truncated: boolean;
  provider: { enabled: boolean; name: string };
}

const MAX_SUMMARY_ROWS = 200;

/** The market page: the parameters, the provider's status and the statistics from today on (12 months). */
export async function marketOverview(organizationId: string, today: string): Promise<MarketOverview> {
  const [params, total, obs] = await Promise.all([
    marketParams(organizationId),
    db.marketObservation.count({ where: { organizationId } }),
    db.marketObservation.findMany({
      where: { organizationId, date: { gte: asDate(today), lt: asDate(addNights(today, 366)) } },
      select: { neighbourhood: true, bedrooms: true, date: true, priceCents: true, occupied: true },
      take: 50_000,
    }),
  ]);
  const all = marketSummary(obs.map((o) => ({ ...o, date: isoNight(o.date) })));
  const provider = marketProviderFromEnv();
  return { params: params ?? DEFAULT_MARKET_SIGNAL, total, rows: all.slice(0, MAX_SUMMARY_ROWS), truncated: all.length > MAX_SUMMARY_ROWS, provider: { enabled: provider.enabled, name: provider.name } };
}
