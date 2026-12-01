import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";
import { isoNight } from "@/lib/pricing";
import { checkPromo, normalizeCode, promoDiscount, type PromoInput, type PromoRefusal, type PromoRule } from "@/lib/promo";
import { recordAudit } from "./audit";
import type { Authorized } from "./authz";
import { db } from "./db";
import { AppError } from "./errors";

/**
 * Promo codes of the direct site (V2-3): the staff's codes (associés, Site direct → Codes promo) and their use in a
 * direct booking. Every function takes the organization and only reads or writes its rows (also enforced by RLS);
 * a code of another organization reads as unknown. Writes are audited. Rules: lib/promo/rules.ts.
 */

const asDate = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00Z`) : null);
const NOT_FOUND = () => new AppError(404, "NOT_FOUND", "Code promo introuvable.");

const ruleSelect = {
  id: true,
  code: true,
  kind: true,
  percentBps: true,
  amountCents: true,
  validFrom: true,
  validUntil: true,
  minNights: true,
  maxUses: true,
  oncePerGuest: true,
  allListings: true,
  active: true,
  note: true,
  createdAt: true,
  listings: { select: { listingId: true } },
} satisfies Prisma.PromoCodeSelect;

type Row = Prisma.PromoCodeGetPayload<{ select: typeof ruleSelect }>;

export interface PromoView extends PromoRule {
  id: string;
  note: string;
  createdAt: Date;
  /** Confirmed bookings made with the code. */
  uses: number;
}

const toRule = (r: Row): PromoRule => ({
  code: r.code,
  kind: r.kind,
  percentBps: r.percentBps,
  amountCents: r.amountCents,
  validFrom: r.validFrom ? isoNight(r.validFrom) : null,
  validUntil: r.validUntil ? isoNight(r.validUntil) : null,
  minNights: r.minNights,
  maxUses: r.maxUses,
  oncePerGuest: r.oncePerGuest,
  allListings: r.allListings,
  listingIds: r.listings.map((l) => l.listingId),
  active: r.active,
});

const confirmedUses = (promoCodeId: string, organizationId: string, guestId?: string): Prisma.PromoRedemptionWhereInput => ({
  promoCodeId,
  organizationId,
  booking: { status: "CONFIRMED" },
  ...(guestId && { guestId }),
});

export async function listPromoCodes(organizationId: string): Promise<PromoView[]> {
  const rows = await db.promoCode.findMany({ where: { organizationId }, select: ruleSelect, orderBy: [{ active: "desc" }, { createdAt: "desc" }] });
  const uses = await db.promoRedemption.groupBy({ by: ["promoCodeId"], where: { organizationId, booking: { status: "CONFIRMED" } }, _count: { _all: true } });
  const count = new Map(uses.map((u) => [u.promoCodeId, u._count._all]));
  return rows.map((r) => ({ ...toRule(r), id: r.id, note: r.note, createdAt: r.createdAt, uses: count.get(r.id) ?? 0 }));
}

export async function getPromoCode(organizationId: string, id: string): Promise<PromoView | null> {
  const r = await db.promoCode.findFirst({ where: { id, organizationId }, select: ruleSelect });
  if (!r) return null;
  const uses = await db.promoRedemption.count({ where: confirmedUses(r.id, organizationId) });
  return { ...toRule(r), id: r.id, note: r.note, createdAt: r.createdAt, uses };
}

async function checkListings(tx: Prisma.TransactionClient, organizationId: string, ids: readonly string[]) {
  if (!ids.length) return;
  const n = await tx.listing.count({ where: { organizationId, category: "HOME", id: { in: [...ids] } } });
  if (n !== ids.length) throw new AppError(404, "NOT_FOUND", "Logement introuvable.");
}

const data = (i: PromoInput) => ({
  code: i.code,
  kind: i.kind,
  percentBps: i.kind === "PERCENT" ? i.percentBps : null,
  amountCents: i.kind === "FIXED" ? i.amountCents : null,
  validFrom: asDate(i.validFrom),
  validUntil: asDate(i.validUntil),
  minNights: i.minNights,
  maxUses: i.maxUses,
  oncePerGuest: i.oncePerGuest,
  allListings: i.allListings,
  active: i.active,
  note: i.note,
});

const audited = (i: PromoInput) => ({ ...i, listingIds: [...i.listingIds] });

function duplicate(e: unknown): boolean {
  return e instanceof Error && /Unique constraint|P2002/.test(`${e.message} ${(e as { code?: string }).code ?? ""}`);
}

export async function createPromoCode(actor: Authorized, input: PromoInput): Promise<{ id: string }> {
  const { organizationId } = actor;
  try {
    return await db.$transaction(async (tx) => {
      await checkListings(tx, organizationId, input.listingIds);
      const p = await tx.promoCode.create({ data: { organizationId, ...data(input) }, select: { id: true } });
      if (!input.allListings) await tx.promoCodeListing.createMany({ data: input.listingIds.map((listingId) => ({ promoCodeId: p.id, listingId, organizationId })) });
      await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "promo.created", targetType: "promo_code", targetId: p.id, details: audited(input) });
      return p;
    });
  } catch (e) {
    if (duplicate(e)) throw new AppError(409, "DUPLICATE", "Ce code existe déjà.");
    throw e;
  }
}

export async function updatePromoCode(actor: Authorized, id: string, input: PromoInput): Promise<void> {
  const { organizationId } = actor;
  try {
    await db.$transaction(async (tx) => {
      const before = await tx.promoCode.findFirst({ where: { id, organizationId }, select: ruleSelect });
      if (!before) throw NOT_FOUND();
      await checkListings(tx, organizationId, input.listingIds);
      await tx.promoCode.update({ where: { id }, data: data(input) });
      await tx.promoCodeListing.deleteMany({ where: { promoCodeId: id, organizationId } });
      if (!input.allListings) await tx.promoCodeListing.createMany({ data: input.listingIds.map((listingId) => ({ promoCodeId: id, listingId, organizationId })) });
      await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "promo.updated", targetType: "promo_code", targetId: id, details: { before: { ...toRule(before), listingIds: [...toRule(before).listingIds] }, after: audited(input) } });
    });
  } catch (e) {
    if (duplicate(e)) throw new AppError(409, "DUPLICATE", "Ce code existe déjà.");
    throw e;
  }
}

/** Deletes a code never used; a code used by a booking is kept (turn it off instead). */
export async function deletePromoCode(actor: Authorized, id: string): Promise<void> {
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    const p = await tx.promoCode.findFirst({ where: { id, organizationId }, select: { code: true, _count: { select: { redemptions: true } } } });
    if (!p) throw NOT_FOUND();
    if (p._count.redemptions > 0) throw new AppError(409, "PROMO_USED", "Ce code a déjà servi : désactivez-le plutôt que de le supprimer.");
    await tx.promoCode.delete({ where: { id } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "promo.deleted", targetType: "promo_code", targetId: id, details: { code: p.code } });
  });
}

export type PromoEvaluation = { ok: true; promoCodeId: string; code: string; discountCents: number } | { ok: false; code: string | null; reason: PromoRefusal };

/**
 * Whether `raw` gives a discount on this stay, and how much (on the nights: lib/promo/rules.ts). With `lock`, the
 * code's row is locked (FOR UPDATE) so that two bookings can't both take its last use — inside the booking's
 * transaction. An unknown, malformed or inactive code reads as PROMO_UNKNOWN.
 */
export async function evaluatePromo(
  tx: Prisma.TransactionClient,
  organizationId: string,
  raw: string,
  stay: { listingId: string; nights: number; stayCents: number; guestId: string | null; today: string },
  opts: { lock?: boolean } = {},
): Promise<PromoEvaluation> {
  const code = normalizeCode(raw);
  if (!code) return { ok: false, code: null, reason: "PROMO_UNKNOWN" };
  if (opts.lock) await tx.$queryRaw`SELECT "id" FROM "promo_codes" WHERE "organizationId" = ${organizationId} AND "code" = ${code} FOR UPDATE`;
  const row = await tx.promoCode.findFirst({ where: { organizationId, code }, select: ruleSelect });
  if (!row) return { ok: false, code, reason: "PROMO_UNKNOWN" };
  const rule = toRule(row);
  const [uses, guestUses] = await Promise.all([
    rule.maxUses !== null ? tx.promoRedemption.count({ where: confirmedUses(row.id, organizationId) }) : Promise.resolve(0),
    rule.oncePerGuest && stay.guestId ? tx.promoRedemption.count({ where: confirmedUses(row.id, organizationId, stay.guestId) }) : Promise.resolve(0),
  ]);
  const check = checkPromo(rule, { listingId: stay.listingId, nights: stay.nights, today: stay.today, uses, guestUses });
  if (!check.ok) return { ok: false, code, reason: check.reason };
  return { ok: true, promoCodeId: row.id, code, discountCents: promoDiscount(rule, stay.stayCents) };
}

/** The refusal as an error (the guest's pages show a text per code). */
export function promoError(reason: PromoRefusal): AppError {
  const fr: Record<PromoRefusal, string> = {
    PROMO_UNKNOWN: "Ce code promo n'existe pas.",
    PROMO_NOT_YET: "Ce code promo n'est pas encore valable.",
    PROMO_EXPIRED: "Ce code promo n'est plus valable.",
    PROMO_MIN_NIGHTS: "Ce code promo demande un séjour plus long.",
    PROMO_LISTING: "Ce code promo ne s'applique pas à ce logement.",
    PROMO_USED_UP: "Ce code promo a atteint son nombre d'utilisations.",
    PROMO_ALREADY_USED: "Vous avez déjà utilisé ce code promo.",
  };
  return new AppError(422, reason, fr[reason]);
}
