import { applyBps } from "../finance/rounding";

/**
 * Cancellation policies (V2-1), pure. A home has one (Listing.cancellationPolicy, else the organization's default):
 * FLEXIBLE, MODERATE, STRICT, each a list of tiers « cancelled at least `days` days before arrival → `refundBps` of the
 * stay refunded », the organization's parameters (PaymentSettings.cancellationTiers). DEFAULT_TIERS are PLACEHOLDERS
 * « à valider » by the associés (and their lawyer: loi 31-08 on consumer protection for the guests' information):
 * - FLEXIBLE: 100 % until the day before arrival;
 * - MODERATE: 100 % until 5 days before, 50 % until the day before;
 * - STRICT: 100 % until 14 days before, 50 % until 7 days before;
 * nothing after the last tier. A booking keeps the policy and tiers of its booking day (BookingPaymentPlan).
 *
 * **Refund on cancellation**: the organization keeps total × (100 % − refund %) of the stay (rounded to the centime),
 * never more than what was paid; everything paid above it is refunded. A deposit smaller than what may be kept is kept
 * whole and nothing more is asked.
 */

export type PolicyKey = "FLEXIBLE" | "MODERATE" | "STRICT";
export const POLICIES: readonly PolicyKey[] = ["FLEXIBLE", "MODERATE", "STRICT"];

export interface Tier {
  /** Cancelled at least this many days before arrival (0 = the arrival day). */
  days: number;
  /** 0–10000. */
  refundBps: number;
}

export const DEFAULT_TIERS: Record<PolicyKey, Tier[]> = {
  FLEXIBLE: [{ days: 1, refundBps: 10_000 }],
  MODERATE: [
    { days: 5, refundBps: 10_000 },
    { days: 1, refundBps: 5_000 },
  ],
  STRICT: [
    { days: 14, refundBps: 10_000 },
    { days: 7, refundBps: 5_000 },
  ],
};

export const MAX_TIERS = 5;

/** Valid tiers (days 0–365, refund 0–10000, at most MAX_TIERS, distinct days), sorted by days descending; null if not. */
export function normalizeTiers(raw: unknown): Tier[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_TIERS) return null;
  const out: Tier[] = [];
  for (const t of raw) {
    if (!t || typeof t !== "object") return null;
    const { days, refundBps } = t as Record<string, unknown>;
    if (!Number.isSafeInteger(days) || (days as number) < 0 || (days as number) > 365) return null;
    if (!Number.isSafeInteger(refundBps) || (refundBps as number) < 0 || (refundBps as number) > 10_000) return null;
    out.push({ days: days as number, refundBps: refundBps as number });
  }
  if (new Set(out.map((t) => t.days)).size !== out.length) return null;
  return out.sort((a, b) => b.days - a.days);
}

/** Every policy's tiers from the stored JSON; a missing or invalid policy takes its default. */
export function parseTiers(json: unknown): Record<PolicyKey, Tier[]> {
  const obj = json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, unknown>) : {};
  return Object.fromEntries(POLICIES.map((p) => [p, normalizeTiers(obj[p]) ?? DEFAULT_TIERS[p]])) as Record<PolicyKey, Tier[]>;
}

/** The refund rate for a cancellation `daysBefore` days before arrival: the first tier it reaches (tiers by days desc). */
export function refundBpsFor(tiers: readonly Tier[], daysBefore: number): number {
  const sorted = [...tiers].sort((a, b) => b.days - a.days);
  for (const t of sorted) if (daysBefore >= t.days) return t.refundBps;
  return 0;
}

const DAY = 86_400_000;
const ms = (iso: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new RangeError(`not a yyyy-MM-dd date: ${iso}`);
  return Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
};

/** Whole days from `today` to the arrival (negative once the stay has started). */
export function daysBeforeArrival(checkIn: string, today: string): number {
  return Math.round((ms(checkIn) - ms(today)) / DAY);
}

export interface CancellationRefund {
  refundBps: number;
  /** What the policy lets the organization keep of the stay (total − refundable part). */
  keepTargetCents: number;
  /** What is kept: min(paid, keepTarget). */
  keepCents: number;
  /** What is given back: paid − kept. */
  refundCents: number;
}

export function cancellationRefund(i: { totalCents: number; paidNetCents: number; tiers: readonly Tier[]; daysBefore: number }): CancellationRefund {
  if (!Number.isSafeInteger(i.totalCents) || i.totalCents < 0) throw new RangeError(`invalid total: ${i.totalCents}`);
  if (!Number.isSafeInteger(i.paidNetCents)) throw new RangeError(`invalid paid amount: ${i.paidNetCents}`);
  const refundBps = refundBpsFor(i.tiers, i.daysBefore);
  const keepTargetCents = i.totalCents - applyBps(i.totalCents, refundBps);
  const paid = Math.max(0, i.paidNetCents);
  const keepCents = Math.min(paid, keepTargetCents);
  return { refundBps, keepTargetCents, keepCents, refundCents: paid - keepCents };
}

/**
 * Shares a refund between payments, the most recent first (a balance before its deposit), each up to what it can
 * still refund. Returns the allocations (amount > 0) and what could not be allocated (0 normally).
 */
export function allocateRefund(payments: readonly { id: string; refundableCents: number }[], amountCents: number): { allocations: { id: string; amountCents: number }[]; leftCents: number } {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) throw new RangeError(`invalid refund: ${amountCents}`);
  let left = amountCents;
  const allocations: { id: string; amountCents: number }[] = [];
  for (const p of payments) {
    if (left <= 0) break;
    const take = Math.min(left, Math.max(0, p.refundableCents));
    if (take > 0) {
      allocations.push({ id: p.id, amountCents: take });
      left -= take;
    }
  }
  return { allocations, leftCents: left };
}
