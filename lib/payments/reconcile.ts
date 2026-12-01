import { balanceState, type PlanLike } from "./amounts";

/**
 * Automatic reconciliation of online payments with the finances (V2-1), pure. The journal (lot 6) holds, for every
 * payment, PAYMENT_RECEIVED (+ amount, once succeeded), PAYMENT_FEE (+ the provider's fee) and PAYMENT_REFUNDED (− each
 * succeeded refund): what the payments table says must equal what the journal says, entry by entry
 * (lib/finance/post.ts syncPaymentFinance posts the differences, idempotently). Here: what each line should hold, and
 * the items that need an associé — « non rapprochés ».
 */

export interface JournalSums {
  received: number;
  fee: number;
  refunded: number;
}

export interface ReconPayment {
  id: string;
  status: string;
  purpose: string;
  amountCents: number;
  refundedCents: number;
  feeCents: number;
  anomaly: string | null;
  /** BOOKING payment that succeeded while its booking doesn't exist yet. */
  awaitingBooking: boolean;
  pendingRefundCents: number;
  failedRefunds: number;
  journal: JournalSums;
}

export type PaymentIssue = "JOURNAL_MISMATCH" | "ANOMALY" | "BOOKING_MISSING" | "REFUND_PENDING" | "REFUND_FAILED";

export function expectedJournal(p: Pick<ReconPayment, "status" | "amountCents" | "feeCents" | "refundedCents">): JournalSums {
  const ok = p.status === "SUCCEEDED";
  return { received: ok ? p.amountCents : 0, fee: ok ? p.feeCents : 0, refunded: -p.refundedCents };
}

export function paymentIssues(p: ReconPayment): PaymentIssue[] {
  const out: PaymentIssue[] = [];
  const e = expectedJournal(p);
  // A succeeded booking payment waiting for its booking is posted once the booking exists (or the refund is decided).
  if (!p.awaitingBooking && (e.received !== p.journal.received || e.fee !== p.journal.fee || e.refunded !== p.journal.refunded)) out.push("JOURNAL_MISMATCH");
  if (p.anomaly) out.push("ANOMALY");
  if (p.awaitingBooking) out.push("BOOKING_MISSING");
  if (p.pendingRefundCents > 0) out.push("REFUND_PENDING");
  if (p.failedRefunds > 0) out.push("REFUND_FAILED");
  return out;
}

export interface ReconBooking {
  bookingId: string;
  status: "CONFIRMED" | "CANCELLED";
  plan: PlanLike;
  paidNetCents: number;
  /** For a cancelled booking: what its policy lets the organization keep (lib/payments/cancellation.ts). */
  policyKeepCents: number | null;
}

export type BookingIssue = "OVERDUE" | "OVERPAID" | "CANCELLED_TO_REFUND";

/** What is expected of a booking paid online vs what was paid, and its issue if any. */
export function bookingIssue(b: ReconBooking, today: string): { expectedCents: number; paidCents: number; dueCents: number; issue: BookingIssue | null } {
  if (b.status === "CANCELLED") {
    const keep = b.policyKeepCents ?? 0;
    return { expectedCents: keep, paidCents: b.paidNetCents, dueCents: 0, issue: b.paidNetCents > keep ? "CANCELLED_TO_REFUND" : null };
  }
  const s = balanceState(b.plan, b.paidNetCents, today);
  const issue = s.state === "OVERDUE" ? "OVERDUE" : s.state === "OVERPAID" ? "OVERPAID" : null;
  return { expectedCents: b.plan.totalCents, paidCents: b.paidNetCents, dueCents: Math.max(0, s.dueCents), issue };
}
