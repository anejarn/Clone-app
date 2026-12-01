import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { decryptSecret, encryptSecret, SecretDecryptError, type SecretContext } from "@/lib/secrets/access-codes";
import { addNights, MIN_NIGHTLY_CENTS } from "@/lib/pricing";
import { MAX_STAY_NIGHTS } from "@/lib/listing/stay";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { bindRequestToOrganization, runAsSystem } from "../db-scope";
import { AppError } from "../errors";
import { errorResponse } from "../http";
import { clientKey, FailureLimiter, RateLimiter } from "../rate-limit";
import { listingSelect, writeNights } from "./apply";

/**
 * The external dynamic-pricing tool (V2-4): an organization may hand the prices of chosen homes
 * (revenue_listings.externalPricing) to a specialised tool. The tool posts nightly prices to
 * POST /api/pricing-import/<token>; the 256-bit token is the organization's, stored as SHA-256 (the lookup key) and
 * encrypted (to show it again), like the inbound e-mail token (lib/server/channels/email/address.ts). Each price is
 * checked against the home's floor / ceiling and minimum stay, written as the night's revenue price, journaled
 * (origin IMPORT, source = the tool's name) and reported to the platforms; Sigma's suggestions and automatic mode skip
 * those homes (lib/server/revenue/plan.ts, apply.ts). ADMIN only for the settings.
 */

export const TOOL_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const ctx = (organizationId: string): SecretContext => ({ organizationId, purpose: "pricing-tool-token" });

export function hashToolToken(token: string): string {
  return createHash("sha256").update(`pricing-tool:${token}`, "utf8").digest("hex");
}

export function toolImportUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}/api/pricing-import/${token}`;
}

export async function issueToolToken(actor: Authorized): Promise<{ token: string }> {
  const token = randomBytes(32).toString("base64url");
  await db.$transaction(async (tx) => {
    const before = await tx.organization.findUniqueOrThrow({ where: { id: actor.organizationId }, select: { pricingToolTokenHash: true } });
    await tx.organization.update({
      where: { id: actor.organizationId },
      data: { pricingToolTokenHash: hashToolToken(token), pricingToolTokenEnc: encryptSecret(token, ctx(actor.organizationId)), pricingToolTokenIssuedAt: new Date() },
    });
    await recordAudit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "pricing_tool.token_issued", targetType: "organization", targetId: actor.organizationId, details: { regenerated: !!before.pricingToolTokenHash } });
  });
  return { token };
}

export async function revokeToolToken(actor: Authorized): Promise<void> {
  await db.$transaction(async (tx) => {
    const r = await tx.organization.updateMany({ where: { id: actor.organizationId, pricingToolTokenHash: { not: null } }, data: { pricingToolTokenHash: null, pricingToolTokenEnc: null, pricingToolTokenIssuedAt: null } });
    if (r.count === 0) throw new AppError(409, "NO_TOKEN", "Aucune adresse d'import active.");
    await recordAudit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "pricing_tool.token_revoked", targetType: "organization", targetId: actor.organizationId });
  });
}

export async function saveToolName(actor: Authorized, name: string): Promise<void> {
  const clean = name.trim().replace(/\s+/g, " ").slice(0, 80);
  await db.$transaction(async (tx) => {
    await tx.organization.update({ where: { id: actor.organizationId }, data: { pricingToolName: clean } });
    await recordAudit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "pricing_tool.settings_updated", targetType: "organization", targetId: actor.organizationId, details: { name: clean } });
  });
}

/** Hands a home's prices to the tool (on) or takes them back (off). The home must be under revenue management. */
export async function setExternalPricing(actor: Authorized, listingId: string, on: boolean): Promise<void> {
  await db.$transaction(async (tx) => {
    const managed = await tx.revenueListing.findFirst({ where: { listingId, organizationId: actor.organizationId, listing: { category: "HOME" } }, select: { externalPricing: true } });
    if (!managed) {
      const exists = await tx.listing.count({ where: { id: listingId, organizationId: actor.organizationId, category: "HOME" } });
      if (!exists) throw new AppError(404, "NOT_FOUND", "Logement introuvable.");
      throw new AppError(409, "NOT_MANAGED", "Activez d'abord la gestion des revenus de ce logement (plancher et plafond).");
    }
    if (managed.externalPricing === on) return;
    await tx.revenueListing.update({ where: { listingId }, data: { externalPricing: on } });
    // Sigma's own suggestions to validate no longer apply.
    if (on) await tx.revenueSuggestion.deleteMany({ where: { organizationId: actor.organizationId, listingId, status: "PENDING" } });
    await recordAudit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "pricing_tool.listing_updated", targetType: "listing", targetId: listingId, details: { externalPricing: on } });
  });
}

export interface ToolOverview {
  name: string;
  url: string | null;
  issuedAt: Date | null;
  homes: { id: string; title: string; managed: { floorCents: number; ceilingCents: number; externalPricing: boolean } | null }[];
}

export async function toolOverview(organizationId: string, origin: string): Promise<ToolOverview> {
  const [o, homes] = await Promise.all([
    db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { pricingToolName: true, pricingToolTokenEnc: true, pricingToolTokenIssuedAt: true } }),
    db.listing.findMany({ where: { organizationId, category: "HOME" }, select: { id: true, title: true, revenueListing: { select: { floorCents: true, ceilingCents: true, externalPricing: true } } }, orderBy: [{ title: "asc" }, { id: "asc" }] }),
  ]);
  let url: string | null = null;
  if (o.pricingToolTokenEnc) {
    try {
      url = toolImportUrl(origin, decryptSecret(o.pricingToolTokenEnc, ctx(organizationId)));
    } catch (e) {
      if (!(e instanceof SecretDecryptError)) throw e;
      console.error(`pricing tool token of ${organizationId} unreadable: ${e.message}`);
    }
  }
  return { name: o.pricingToolName, url, issuedAt: o.pricingToolTokenIssuedAt, homes: homes.map((h) => ({ id: h.id, title: h.title, managed: h.revenueListing })) };
}

/** The organization a tool token belongs to; null for an unknown, malformed or revoked one. Binds the request. */
export async function organizationOfToolToken(token: string): Promise<string | null> {
  if (!TOOL_TOKEN_RE.test(token)) return null;
  // Lookup by the token's hash on the owner role (documented bypass, docs/DEPLOIEMENT.md); the request is then
  // confined to that organization.
  const o = await runAsSystem("pricing tool token lookup", () => db.organization.findUnique({ where: { pricingToolTokenHash: hashToolToken(token) }, select: { id: true } }));
  if (o) bindRequestToOrganization(o.id);
  return o?.id ?? null;
}

/** 20 bad tokens per client address in 10 minutes; 60 imports per organization in 10 minutes. Per process. */
export const toolLimits = {
  badTokens: new FailureLimiter(20, 10 * 60_000),
  perOrganization: new RateLimiter(60, 10 * 60_000),
  reset() {
    this.badTokens.reset();
    this.perOrganization.reset();
  },
};

export async function toolOrganization(request: Request, token: string): Promise<string | Response> {
  const client = clientKey(request.headers);
  if (client && toolLimits.badTokens.blocked(client)) return errorResponse(429, "TOO_MANY_REQUESTS", "Trop de tentatives.");
  const organizationId = await organizationOfToolToken(token);
  if (!organizationId) {
    if (client) toolLimits.badTokens.fail(client);
    return errorResponse(404, "NOT_FOUND", "Adresse inconnue.");
  }
  if (!toolLimits.perOrganization.take(organizationId)) return errorResponse(429, "TOO_MANY_REQUESTS", "Trop d'envois : réessayez dans quelques minutes.");
  return organizationId;
}

export const MAX_IMPORT_LINES = 2_000;
/** How far ahead a price may be sent. */
export const IMPORT_HORIZON_DAYS = 730;

export const importSchema = z.object({
  reason: z.string().max(500).optional(),
  prices: z
    .array(
      z.object({
        listingId: z.string().min(1).max(64),
        night: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        priceCents: z.number().int(),
        minNights: z.number().int().nullish(),
      }),
    )
    .min(1)
    .max(MAX_IMPORT_LINES),
});
export type ImportBody = z.infer<typeof importSchema>;

export interface ImportLineError {
  /** 0-based index in `prices`. */
  index: number;
  code: "NOT_FOUND" | "NOT_EXTERNAL" | "PAST_NIGHT" | "TOO_FAR" | "INVALID_NIGHT" | "BELOW_FLOOR" | "ABOVE_CEILING" | "INVALID_PRICE" | "MIN_NIGHTS" | "DUPLICATE";
  message: string;
}

const validDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
};

/**
 * Imports the tool's prices for the organization: all lines are checked first, and nothing is written when one is
 * refused (422 with every error). Then one batch (undo from the journal), one transaction.
 */
export async function importExternalPrices(organizationId: string, body: ImportBody, today: string): Promise<{ batchId: string; nights: number; changed: number }> {
  const listingIds = [...new Set(body.prices.map((p) => p.listingId))];
  const [org, homes] = await Promise.all([
    db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { pricingToolName: true } }),
    db.listing.findMany({ where: { organizationId, category: "HOME", id: { in: listingIds } }, select: { ...listingSelect, revenueListing: { select: { floorCents: true, ceilingCents: true, externalPricing: true } } } }),
  ]);
  const homeOf = new Map(homes.map((h) => [h.id, h]));
  const last = addNights(today, IMPORT_HORIZON_DAYS);
  const errors: ImportLineError[] = [];
  const seen = new Set<string>();
  body.prices.forEach((p, index) => {
    const err = (code: ImportLineError["code"], message: string) => errors.push({ index, code, message });
    const h = homeOf.get(p.listingId);
    if (!h) return err("NOT_FOUND", "Logement introuvable.");
    if (!h.revenueListing?.externalPricing) return err("NOT_EXTERNAL", "Ce logement n'est pas confié à l'outil externe.");
    if (!validDay(p.night)) return err("INVALID_NIGHT", "Date invalide.");
    if (p.night < today) return err("PAST_NIGHT", "Nuit passée.");
    if (p.night > last) return err("TOO_FAR", `Nuit au-delà de ${IMPORT_HORIZON_DAYS} jours.`);
    if (seen.has(`${p.listingId}|${p.night}`)) return err("DUPLICATE", "Même logement et même nuit deux fois.");
    seen.add(`${p.listingId}|${p.night}`);
    if (p.priceCents < MIN_NIGHTLY_CENTS || p.priceCents > 100_000_000) return err("INVALID_PRICE", "Prix invalide.");
    if (p.priceCents < h.revenueListing.floorCents) return err("BELOW_FLOOR", "Prix sous le prix plancher.");
    if (p.priceCents > h.revenueListing.ceilingCents) return err("ABOVE_CEILING", "Prix au-dessus du prix plafond.");
    if (p.minNights != null && (p.minNights < h.minNights || p.minNights > MAX_STAY_NIGHTS)) return err("MIN_NIGHTS", `Séjour minimum entre ${h.minNights} (celui du logement) et ${MAX_STAY_NIGHTS} nuits.`);
  });
  if (errors.length) throw new ImportRefused(errors);

  const batchId = randomUUID();
  const source = (org.pricingToolName || "outil externe").slice(0, 80);
  const reason = (body.reason ?? "").trim().slice(0, 500);
  const changed = await db.$transaction(
    async (tx) => {
      let n = 0;
      for (const id of listingIds) {
        const h = homeOf.get(id)!;
        n += await writeNights(
          tx,
          organizationId,
          h,
          body.prices.filter((p) => p.listingId === id).map((p) => ({ night: p.night, priceCents: p.priceCents, minNights: p.minNights ?? null, suggestionId: null })),
          { origin: "IMPORT", actorId: null, batchId, reason, source },
        );
      }
      await recordAudit(tx, { organizationId, actorId: null, action: "pricing_tool.imported", targetType: "organization", targetId: organizationId, details: { batchId, lines: body.prices.length, changed: n, listings: listingIds, source } });
      return n;
    },
    { timeout: 60_000, maxWait: 10_000 },
  );
  return { batchId, nights: body.prices.length, changed };
}

export class ImportRefused extends AppError {
  constructor(readonly errors: ImportLineError[]) {
    super(422, "INVALID_PRICES", `${errors.length} ligne${errors.length > 1 ? "s" : ""} refusée${errors.length > 1 ? "s" : ""} : rien n'a été importé.`);
  }
}
