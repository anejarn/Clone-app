import { addNights } from "../pricing/engine";
import { applyBps } from "../finance/rounding";

/**
 * The money rules of online payment (V2-1), pure: no database, no clock. Amounts are integer centimes of dirham (MAD),
 * rates basis points (3000 = 30 %), days yyyy-MM-dd (the home's local date). Rounding: the lot 6 rule
 * (lib/finance/rounding.ts) — to the centime, halves away from zero.
 *
 * **What a direct booking pays online**: its total (nights + cleaning − promo discount, Booking.totalCents). The taxe de
 * séjour is not collected online in V2-1 (it depends on the travellers, known at check-in: lib/tax/engine.ts).
 *
 * **Plan** (bookingPlan): FULL — everything at booking. DEPOSIT — deposit = total × depositBps (rounded; at least one
 * centime), balance = total − deposit, due `balanceDueDays` before arrival. A stay whose balance would already be due
 * (arrival within balanceDueDays, due day ≤ today) is paid in full at booking; so is a deposit that rounds to the total.
 *
 * **What to pay now** (amountDueNow): nothing paid yet → the deposit (or everything when FULL, or when the due day has
 * come); something paid → the rest (BALANCE). Never more than what remains, never zero.
 *
 * **Provider fee** (providerFee): feeBps × amount (rounded) + a fixed fee per payment, at most the amount — a cost of
 * the organization, posted as PAYMENT_FEE; the parameters come from the bank's contract.
 */

export type PlanMode = "DEPOSIT" | "FULL";
export type PaymentPartKey = "DEPOSIT" | "BALANCE" | "FULL";

export interface BookingPlanInput {
  totalCents: number;
  mode: PlanMode;
  depositBps: number;
  balanceDueDays: number;
  /** yyyy-MM-dd. */
  checkIn: string;
  /** yyyy-MM-dd, the home's local date. */
  today: string;
}

export interface BookingPlan {
  mode: PlanMode;
  totalCents: number;
  depositCents: number;
  balanceCents: number;
  /** yyyy-MM-dd; null when FULL. */
  balanceDueOn: string | null;
}

function assertCents(n: number, what: string) {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`${what} is not a non-negative amount of centimes: ${n}`);
}

export function bookingPlan(i: BookingPlanInput): BookingPlan {
  assertCents(i.totalCents, "totalCents");
  if (i.totalCents === 0) throw new RangeError("nothing to pay");
  if (!Number.isSafeInteger(i.depositBps) || i.depositBps < 0 || i.depositBps > 10_000) throw new RangeError(`invalid depositBps: ${i.depositBps}`);
  if (!Number.isSafeInteger(i.balanceDueDays) || i.balanceDueDays < 0) throw new RangeError(`invalid balanceDueDays: ${i.balanceDueDays}`);
  const full: BookingPlan = { mode: "FULL", totalCents: i.totalCents, depositCents: i.totalCents, balanceCents: 0, balanceDueOn: null };
  if (i.mode === "FULL") return full;
  const dueOn = addNights(i.checkIn, -i.balanceDueDays);
  if (dueOn <= i.today) return full;
  const deposit = Math.max(1, applyBps(i.totalCents, i.depositBps));
  if (deposit >= i.totalCents) return full;
  return { mode: "DEPOSIT", totalCents: i.totalCents, depositCents: deposit, balanceCents: i.totalCents - deposit, balanceDueOn: dueOn };
}

export interface PlanLike {
  mode: PlanMode | "NONE";
  totalCents: number;
  depositCents: number;
  balanceDueOn: string | null;
}

/** What the payer should pay now, given what was paid net of refunds; null when nothing is due. */
export function amountDueNow(plan: PlanLike, paidNetCents: number, today: string): { part: PaymentPartKey; amountCents: number } | null {
  assertCents(plan.totalCents, "totalCents");
  if (!Number.isSafeInteger(paidNetCents)) throw new RangeError(`invalid paid amount: ${paidNetCents}`);
  const remaining = plan.totalCents - Math.max(paidNetCents, 0);
  if (remaining <= 0) return null;
  if (paidNetCents <= 0) {
    if (plan.mode !== "DEPOSIT" || (plan.balanceDueOn !== null && plan.balanceDueOn <= today) || plan.depositCents >= plan.totalCents) return { part: "FULL", amountCents: plan.totalCents };
    return { part: "DEPOSIT", amountCents: plan.depositCents };
  }
  return { part: "BALANCE", amountCents: remaining };
}

export type BalanceState = "PAID" | "DEPOSIT_DUE" | "BALANCE_DUE" | "OVERDUE" | "OVERPAID";

/** Where a booking's payments stand (« Mes séjours », reconciliation). */
export function balanceState(plan: PlanLike, paidNetCents: number, today: string): { state: BalanceState; paidCents: number; dueCents: number; dueOn: string | null } {
  const due = plan.totalCents - paidNetCents;
  if (due < 0) return { state: "OVERPAID", paidCents: paidNetCents, dueCents: due, dueOn: null };
  if (due === 0) return { state: "PAID", paidCents: paidNetCents, dueCents: 0, dueOn: null };
  if (paidNetCents <= 0) return { state: "DEPOSIT_DUE", paidCents: paidNetCents, dueCents: due, dueOn: plan.balanceDueOn };
  const overdue = plan.balanceDueOn !== null && plan.balanceDueOn < today;
  return { state: overdue ? "OVERDUE" : "BALANCE_DUE", paidCents: paidNetCents, dueCents: due, dueOn: plan.balanceDueOn };
}

/** The provider's fee of a payment: amount × feeBps (rounded) + fixed, at most the amount. */
export function providerFee(amountCents: number, feeBps: number, fixedCents: number): number {
  assertCents(amountCents, "amountCents");
  assertCents(fixedCents, "fixedCents");
  if (!Number.isSafeInteger(feeBps) || feeBps < 0 || feeBps > 10_000) throw new RangeError(`invalid feeBps: ${feeBps}`);
  return Math.min(amountCents, applyBps(amountCents, feeBps) + fixedCents);
}

/** Net paid by a set of payments: Σ succeeded amounts − Σ their refunds. */
export function paidNet(payments: readonly { status: string; amountCents: number; refundedCents: number }[]): number {
  return payments.filter((p) => p.status === "SUCCEEDED").reduce((s, p) => s + p.amountCents - p.refundedCents, 0);
}

/** What can still be refunded on one payment: its amount − succeeded refunds − refunds in progress. */
export function refundable(p: { status: string; amountCents: number; refundedCents: number }, pendingCents = 0): number {
  if (p.status !== "SUCCEEDED") return 0;
  return Math.max(0, p.amountCents - p.refundedCents - pendingCents);
}

/** The days of a balance reminder: from `reminderDays` before the due day, until it is paid (pure). */
export function reminderDue(dueOn: string | null, today: string, reminderDays: number, lastSentDay: string | null): boolean {
  if (!dueOn) return false;
  if (today < addNights(dueOn, -reminderDays)) return false;
  // Once when the window opens, once again on the due day, never twice the same day.
  if (lastSentDay === null) return true;
  return lastSentDay < dueOn && today >= dueOn;
}
