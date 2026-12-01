import "server-only";
import { todayInTimeZone } from "@/lib/dates";
import { amountDueNow, balanceState, paidNet, refundable, type BalanceState } from "@/lib/payments/amounts";
import { cancellationRefund, daysBeforeArrival, normalizeTiers } from "@/lib/payments/cancellation";
import { bookingIssue, paymentIssues, type BookingIssue, type PaymentIssue } from "@/lib/payments/reconcile";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { toISODate } from "@/lib/search/params";
import type { PaymentPurpose, PaymentStatus, Prisma } from "@/lib/generated/prisma/client";
import { db } from "../db";
import { runAsSystem, runInOrganization } from "../db-scope";
import { keyMatches } from "./keys";
import { receiptNumber } from "./notify";
import { policyRefundFor } from "./refunds";

/** V2-1: what the pages show of the payments — the team's list, detail and reconciliation, the guest's and the payer's. */

export const PAYMENT_STATUSES: readonly PaymentStatus[] = ["PENDING", "SUCCEEDED", "FAILED", "CANCELLED", "EXPIRED"];
export const PAYMENT_PURPOSES: readonly PaymentPurpose[] = ["BOOKING", "SERVICE", "RESIDENT"];

export interface PaymentFilters {
  status?: PaymentStatus;
  purpose?: PaymentPurpose;
  /** yyyy-MM: payments created that month (UTC bounds, wide enough). */
  month?: string;
}

const listSelect = {
  id: true,
  purpose: true,
  part: true,
  status: true,
  amountCents: true,
  refundedCents: true,
  feeCents: true,
  payerName: true,
  provider: true,
  receiptNumber: true,
  anomaly: true,
  createdAt: true,
  paidAt: true,
  bookingId: true,
  serviceRequestId: true,
  residentRequestId: true,
  booking: { select: { checkIn: true, checkOut: true, status: true, listing: { select: { title: true } } } },
  serviceRequest: { select: { titleSnapshot: true } },
  residentRequest: { select: { title: true } },
} satisfies Prisma.PaymentSelect;

export type PaymentRow = Prisma.PaymentGetPayload<{ select: typeof listSelect }> & { receipt: string | null; object: string };

async function prefixOf(organizationId: string) {
  return (await db.paymentSettings.findUnique({ where: { organizationId }, select: { receiptPrefix: true } }))?.receiptPrefix ?? "RC-";
}

function objectOf(p: Pick<PaymentRow, "booking" | "serviceRequest" | "residentRequest">, draft?: unknown): string {
  if (p.booking) return `${p.booking.listing.title} · ${toISODate(p.booking.checkIn)} → ${toISODate(p.booking.checkOut)}`;
  if (p.serviceRequest) return p.serviceRequest.titleSnapshot;
  if (p.residentRequest) return p.residentRequest.title;
  const d = draft as { input?: { checkIn?: string; checkOut?: string } } | null | undefined;
  return d?.input ? `${d.input.checkIn} → ${d.input.checkOut}` : "—";
}

export async function adminPayments(organizationId: string, f: PaymentFilters = {}, take = 200): Promise<PaymentRow[]> {
  const where: Prisma.PaymentWhereInput = { organizationId, ...(f.status && { status: f.status }), ...(f.purpose && { purpose: f.purpose }) };
  if (f.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(f.month)) {
    const [y, m] = f.month.split("-").map(Number);
    where.createdAt = { gte: new Date(Date.UTC(y, m - 1, 1) - 2 * 3_600_000), lt: new Date(Date.UTC(y, m, 1) - 2 * 3_600_000) };
  }
  const [rows, prefix] = await Promise.all([db.payment.findMany({ where, select: { ...listSelect, draft: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take }), prefixOf(organizationId)]);
  return rows.map(({ draft, ...r }) => ({ ...r, receipt: r.receiptNumber ? receiptNumber(prefix, r.receiptNumber) : null, object: objectOf(r, draft) }));
}

export async function adminPayment(organizationId: string, id: string) {
  const p = await db.payment.findFirst({
    where: { id, organizationId },
    select: {
      ...listSelect,
      draft: true,
      payerEmail: true,
      locale: true,
      methodLabel: true,
      providerRef: true,
      failureReason: true,
      endedAt: true,
      receiptSentAt: true,
      refunds: { orderBy: { createdAt: "asc" }, select: { id: true, amountCents: true, status: true, reason: true, policy: true, createdAt: true, completedAt: true, failureReason: true, actorId: true } },
      events: { orderBy: { receivedAt: "asc" }, select: { id: true, eventId: true, status: true, amountCents: true, outcome: true, reason: true, receivedAt: true } },
    },
  });
  if (!p) return null;
  const prefix = await prefixOf(organizationId);
  const pending = p.refunds.filter((r) => r.status === "PENDING").reduce((s, r) => s + r.amountCents, 0);
  const canRefund = refundable(p, pending);
  // The policy's suggestion for a booking payment: the booking's refund still to make, at most this payment's.
  let suggestion: { refundCents: number; refundBps: number; daysBefore: number; policy: string; cancelled: boolean } | null = null;
  if (p.bookingId) {
    const r = await policyRefundFor(organizationId, p.bookingId);
    if (r) suggestion = { refundCents: Math.min(canRefund, r.refundCents), refundBps: r.refundBps, daysBefore: r.daysBefore, policy: r.policy, cancelled: r.cancelled };
  } else if (p.serviceRequestId || p.residentRequestId) suggestion = null;
  const journal = await db.financialEntry.findMany({ where: { organizationId, paymentId: id }, select: { seq: true, kind: true, account: true, period: true, amountCents: true }, orderBy: { seq: "asc" } });
  const { draft, ...rest } = p;
  return { ...rest, receipt: p.receiptNumber ? receiptNumber(prefix, p.receiptNumber) : null, object: objectOf(p, draft), refundableCents: canRefund, suggestion, journal };
}

export interface ReconLine {
  payment: PaymentRow;
  issues: PaymentIssue[];
  journal: { received: number; fee: number; refunded: number };
}

export interface ReconBookingLine {
  bookingId: string;
  title: string;
  checkIn: string;
  status: "CONFIRMED" | "CANCELLED";
  expectedCents: number;
  paidCents: number;
  dueCents: number;
  issue: BookingIssue | null;
}

/**
 * The reconciliation (Paiements → Rapprochement): every payment of the last `days` days with what the journal holds for
 * it (PAYMENT_RECEIVED, PAYMENT_FEE, PAYMENT_REFUNDED) and its issues; the bookings paid online with what was expected
 * vs paid; the callbacks rejected. `unmatchedOnly`: only the lines with an issue.
 */
export async function reconciliation(organizationId: string, opts: { days?: number; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const since = new Date(now.getTime() - (opts.days ?? 120) * 86_400_000);
  const today = toISODate(todayInTimeZone(MARRAKECH_TIMEZONE, now.getTime()));
  const [rows, prefix, sums, refundsAgg, plans, rejected] = await Promise.all([
    db.payment.findMany({ where: { organizationId, createdAt: { gte: since }, status: { not: "PENDING" } }, select: { ...listSelect, draft: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1000 }),
    prefixOf(organizationId),
    db.financialEntry.groupBy({ by: ["paymentId", "account"], where: { organizationId, paymentId: { not: null }, createdAt: { gte: new Date(since.getTime() - 86_400_000) } }, _sum: { amountCents: true } }),
    db.paymentRefund.groupBy({ by: ["paymentId", "status"], where: { organizationId, createdAt: { gte: since } }, _sum: { amountCents: true }, _count: true }),
    db.bookingPaymentPlan.findMany({
      where: { organizationId, booking: { checkOut: { gte: new Date(now.getTime() - 60 * 86_400_000) } } },
      select: { bookingId: true, mode: true, totalCents: true, depositCents: true, balanceDueOn: true, cancellationTiers: true, booking: { select: { status: true, checkIn: true, cancelledAt: true, listing: { select: { title: true } }, payments: { select: { status: true, amountCents: true, refundedCents: true } } } } },
      orderBy: { booking: { checkIn: "asc" } },
      take: 1000,
    }),
    db.paymentEvent.findMany({ where: { organizationId, outcome: "REJECTED", receivedAt: { gte: since } }, select: { id: true, paymentId: true, reason: true, amountCents: true, receivedAt: true }, orderBy: { receivedAt: "desc" }, take: 100 }),
  ]);
  const j = new Map<string, { received: number; fee: number; refunded: number }>();
  for (const s of sums) {
    const e = j.get(s.paymentId!) ?? { received: 0, fee: 0, refunded: 0 };
    const v = s._sum.amountCents ?? 0;
    if (s.account === "PAYMENT_RECEIVED") e.received += v;
    if (s.account === "PAYMENT_FEE") e.fee += v;
    if (s.account === "PAYMENT_REFUNDED") e.refunded += v;
    j.set(s.paymentId!, e);
  }
  const pendingRefund = new Map<string, number>();
  const failedRefund = new Map<string, number>();
  for (const r of refundsAgg) {
    if (r.status === "PENDING") pendingRefund.set(r.paymentId, (pendingRefund.get(r.paymentId) ?? 0) + (r._sum.amountCents ?? 0));
    if (r.status === "FAILED") failedRefund.set(r.paymentId, (failedRefund.get(r.paymentId) ?? 0) + r._count);
  }
  const lines: ReconLine[] = rows.map(({ draft, ...r }) => {
    const journal = j.get(r.id) ?? { received: 0, fee: 0, refunded: 0 };
    const issues = paymentIssues({
      id: r.id,
      status: r.status,
      purpose: r.purpose,
      amountCents: r.amountCents,
      refundedCents: r.refundedCents,
      feeCents: r.feeCents,
      anomaly: r.anomaly,
      awaitingBooking: r.purpose === "BOOKING" && r.status === "SUCCEEDED" && !r.bookingId && !r.anomaly,
      pendingRefundCents: pendingRefund.get(r.id) ?? 0,
      failedRefunds: failedRefund.get(r.id) ?? 0,
      journal,
    });
    return { payment: { ...r, receipt: r.receiptNumber ? receiptNumber(prefix, r.receiptNumber) : null, object: objectOf(r, draft) }, issues, journal };
  });
  const bookings: ReconBookingLine[] = plans.map((p) => {
    const paid = paidNet(p.booking.payments);
    const cancelled = p.booking.status === "CANCELLED";
    const cancelDay = p.booking.cancelledAt ? toISODate(todayInTimeZone(MARRAKECH_TIMEZONE, p.booking.cancelledAt.getTime())) : today;
    const keep = cancelled ? cancellationRefund({ totalCents: p.totalCents, paidNetCents: paid, tiers: normalizeTiers(p.cancellationTiers) ?? [], daysBefore: daysBeforeArrival(toISODate(p.booking.checkIn), cancelDay) }).keepCents : null;
    const r = bookingIssue({ bookingId: p.bookingId, status: p.booking.status, plan: { mode: p.mode, totalCents: p.totalCents, depositCents: p.depositCents, balanceDueOn: p.balanceDueOn ? toISODate(p.balanceDueOn) : null }, paidNetCents: paid, policyKeepCents: keep }, today);
    return { bookingId: p.bookingId, title: p.booking.listing.title, checkIn: toISODate(p.booking.checkIn), status: p.booking.status, ...r };
  });
  const totals = lines.reduce(
    (t, l) => ({ received: t.received + l.journal.received, refunded: t.refunded + l.journal.refunded, fees: t.fees + l.journal.fee }),
    { received: 0, refunded: 0, fees: 0 },
  );
  return { lines, bookings, rejected, totals, unmatched: lines.filter((l) => l.issues.length).length + bookings.filter((b) => b.issue).length + rejected.length };
}

/** « Mes séjours »: each booking's online payments (paid, due, by when, receipts). */
export interface GuestBookingPayment {
  state: BalanceState;
  paidCents: number;
  dueCents: number;
  dueOn: string | null;
  /** What « Payer » charges now (the deposit, or the rest); 0 when nothing is due. */
  nextCents: number;
  receipts: { id: string; number: string }[];
}

export async function guestBookingPayments(organizationId: string, guestId: string, bookingIds: string[]): Promise<Map<string, GuestBookingPayment>> {
  const out = new Map<string, GuestBookingPayment>();
  if (!bookingIds.length) return out;
  const [plans, prefix] = await Promise.all([
    db.bookingPaymentPlan.findMany({
      where: { organizationId, bookingId: { in: bookingIds }, booking: { guestId } },
      select: { bookingId: true, mode: true, totalCents: true, depositCents: true, balanceDueOn: true, booking: { select: { payments: { select: { id: true, status: true, amountCents: true, refundedCents: true, receiptNumber: true }, orderBy: { createdAt: "asc" } } } } },
    }),
    prefixOf(organizationId),
  ]);
  const today = toISODate(todayInTimeZone(MARRAKECH_TIMEZONE));
  for (const p of plans) {
    const plan = { mode: p.mode, totalCents: p.totalCents, depositCents: p.depositCents, balanceDueOn: p.balanceDueOn ? toISODate(p.balanceDueOn) : null };
    const paid = paidNet(p.booking.payments);
    const s = balanceState(plan, paid, today);
    out.set(p.bookingId, { ...s, nextCents: amountDueNow(plan, paid, today)?.amountCents ?? 0, receipts: p.booking.payments.filter((x) => x.status === "SUCCEEDED" && x.receiptNumber).map((x) => ({ id: x.id, number: receiptNumber(prefix, x.receiptNumber!) })) });
  }
  return out;
}

/** The payer's view of one payment (return page, receipt): with the link's key, or as its signed-in payer. */
export async function payerPayment(paymentId: string, access: { key?: unknown; userId?: string | null }) {
  if (typeof paymentId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(paymentId)) return null;
  // Before the key is checked no organization is known: the lookup runs on the owner role (documented bypass), then
  // its queries are confined to the payment's organization.
  const head = await runAsSystem("payment return page: the payment's organization", () => db.payment.findUnique({ where: { id: paymentId }, select: { organizationId: true } }));
  if (!head) return null;
  return runInOrganization(head.organizationId, () => payerPaymentIn(paymentId, access));
}

async function payerPaymentIn(paymentId: string, access: { key?: unknown; userId?: string | null }) {
  const p = await db.payment.findUnique({
    where: { id: paymentId },
    select: {
      id: true,
      organizationId: true,
      purpose: true,
      part: true,
      status: true,
      amountCents: true,
      refundedCents: true,
      anomaly: true,
      receiptNumber: true,
      returnKeyHash: true,
      payerId: true,
      locale: true,
      bookingId: true,
      serviceRequestId: true,
      residentRequestId: true,
      residentRequest: { select: { coproprieteId: true } },
    },
  });
  if (!p) return null;
  const ok = keyMatches(access.key, p.returnKeyHash) || (!!access.userId && p.payerId === access.userId);
  if (!ok) return null;
  const { returnKeyHash: _hash, ...rest } = p;
  void _hash;
  return rest;
}
