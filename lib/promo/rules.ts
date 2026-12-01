/**
 * Promo codes of the direct site (V2-3), pure: no database, no clock. Amounts are integer centimes of dirham (MAD),
 * percentages basis points, days yyyy-MM-dd (the booking day in Marrakech).
 *
 * What a code takes off: the NIGHTS only (Σ of the nights' prices). A percentage is rounded half up to the centime;
 * a fixed amount is taken as it is; either way the discount never exceeds the nights' total (never below zero). The
 * cleaning fee and the (zero) service fee are always due, and the taxe de séjour — computed by its own rule
 * (lib/tax/engine.ts: per guest and night) — is never reduced.
 */

export type PromoKind = "PERCENT" | "FIXED";

export interface PromoRule {
  code: string;
  kind: PromoKind;
  percentBps: number | null;
  amountCents: number | null;
  /** First and last booking day (included); null: open. */
  validFrom: string | null;
  validUntil: string | null;
  minNights: number;
  /** Confirmed bookings allowed with the code; null: unlimited. */
  maxUses: number | null;
  oncePerGuest: boolean;
  allListings: boolean;
  listingIds: readonly string[];
  active: boolean;
}

export type PromoRefusal = "PROMO_UNKNOWN" | "PROMO_NOT_YET" | "PROMO_EXPIRED" | "PROMO_MIN_NIGHTS" | "PROMO_LISTING" | "PROMO_USED_UP" | "PROMO_ALREADY_USED";

export const PROMO_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{2,31}$/;

/** " ete-2027 " → "ETE-2027"; null when it can't be a code (3–32 letters, digits, - or _). */
export function normalizeCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const c = raw.trim().toUpperCase();
  return PROMO_CODE_RE.test(c) ? c : null;
}

export interface PromoContext {
  listingId: string;
  nights: number;
  /** The booking day, yyyy-MM-dd. */
  today: string;
  /** Confirmed bookings already made with the code. */
  uses: number;
  /** Confirmed bookings of this guest with the code. */
  guestUses: number;
}

/** Whether the code applies (in this order: active, dates, home, length, uses, the guest's uses). */
export function checkPromo(rule: PromoRule, ctx: PromoContext): { ok: true } | { ok: false; reason: PromoRefusal } {
  if (!rule.active) return { ok: false, reason: "PROMO_UNKNOWN" };
  if (rule.validFrom && ctx.today < rule.validFrom) return { ok: false, reason: "PROMO_NOT_YET" };
  if (rule.validUntil && ctx.today > rule.validUntil) return { ok: false, reason: "PROMO_EXPIRED" };
  if (!rule.allListings && !rule.listingIds.includes(ctx.listingId)) return { ok: false, reason: "PROMO_LISTING" };
  if (ctx.nights < rule.minNights) return { ok: false, reason: "PROMO_MIN_NIGHTS" };
  if (rule.maxUses !== null && ctx.uses >= rule.maxUses) return { ok: false, reason: "PROMO_USED_UP" };
  if (rule.oncePerGuest && ctx.guestUses > 0) return { ok: false, reason: "PROMO_ALREADY_USED" };
  return { ok: true };
}

function cents(n: number, what: string): void {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`${what}: not an amount of centimes: ${n}`);
}

/** The discount on `nightsCents` (Σ of the nights): never negative, never more than the nights. */
export function promoDiscount(rule: Pick<PromoRule, "kind" | "percentBps" | "amountCents">, nightsCents: number): number {
  cents(nightsCents, "nights");
  let raw: number;
  if (rule.kind === "PERCENT") {
    const bps = rule.percentBps ?? 0;
    if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) throw new RangeError(`not a percentage: ${bps}`);
    // nights × bps / 10 000, half up, in integers.
    raw = Math.floor((2 * nightsCents * bps + 10_000) / 20_000);
  } else {
    raw = rule.amountCents ?? 0;
    cents(raw, "amount");
  }
  return Math.max(0, Math.min(raw, nightsCents));
}

export interface PricedStay {
  /** Σ nights. */
  stayCents: number;
  cleaningFeeCents: number;
  serviceFeeCents: number;
  /** The estimated taxe de séjour (its own rule), or null when none applies. */
  touristTaxCents: number | null;
}

export interface DiscountedStay {
  discountCents: number;
  /** stay − discount + cleaning + service: what the booking records (Booking.totalCents). */
  totalCents: number;
  /** total + tax (the tax unchanged by the code). */
  grandTotalCents: number;
}

/** A stay's amounts once the discount is taken off the nights. */
export function applyDiscount(s: PricedStay, discountCents: number): DiscountedStay {
  cents(s.stayCents, "stay");
  cents(s.cleaningFeeCents, "cleaning");
  cents(s.serviceFeeCents, "service");
  cents(discountCents, "discount");
  if (s.touristTaxCents !== null) cents(s.touristTaxCents, "tax");
  const d = Math.min(discountCents, s.stayCents);
  const totalCents = s.stayCents - d + s.cleaningFeeCents + s.serviceFeeCents;
  return { discountCents: d, totalCents, grandTotalCents: totalCents + (s.touristTaxCents ?? 0) };
}
