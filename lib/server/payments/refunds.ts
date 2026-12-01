import "server-only";
import { todayInTimeZone } from "@/lib/dates";
import { allocateRefund, cancellationRefund, daysBeforeArrival, normalizeTiers, type PolicyKey } from "@/lib/payments/cancellation";
import { paidNet, refundable } from "@/lib/payments/amounts";
import { paymentsProvider } from "@/lib/payments";
import { syncBookingFinance, syncPaymentFinance } from "@/lib/finance/post";
import { toISODate } from "@/lib/search/params";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { Authorized } from "../authz";
import { recordAudit } from "../audit";
import { db } from "../db";
import { AppError } from "../errors";
import { notifyRefund } from "./notify";

/**
 * V2-1: refunds. Every refund is a payment_refunds row (PENDING, then SUCCEEDED or FAILED with the provider's answer),
 * journaled (PAYMENT_REFUNDED, lib/finance/post.ts) and audited. Never more than what remains refundable on the payment
 * (amount − succeeded − pending refunds, checked under the payment's row lock). A full refund of a conciergerie or
 * resident request paid online puts it back to « unpaid » (it can then be cancelled). Partial refunds are allowed.
 *
 * - issueRefund: the mechanism (automatic: dates taken, a guest's cancellation);
 * - refundPaymentAsAdmin: an associé (Paiements → a payment), any amount up to the refundable, with a reason;
 * - refundOnGuestCancellation: a guest cancelling a direct stay from « Mes séjours »: the booking's policy (kept from its
 *   booking day) says how much is kept; the rest of what was paid is refunded, the most recent payment first, and the
 *   split of the cancelled stay keeps what was kept (BookingFinance gross typed « Paiement en ligne : … »).
 */

export async function issueRefund(
  organizationId: string,
  paymentId: string,
  amountCents: number,
  opts: { reason: string; actorId: string | null; policy?: PolicyKey | null; notify?: boolean },
): Promise<{ id: string; status: "SUCCEEDED" | "PENDING" | "FAILED" }> {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new AppError(422, "INVALID_AMOUNT", "Montant de remboursement invalide.");
  const reason = opts.reason.trim().slice(0, 500);
  if (!reason) throw new AppError(422, "INVALID_FIELD", "Indiquez la raison du remboursement.");
  const provider = paymentsProvider();
  const { refund, providerRef } = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "payments" WHERE "id" = ${paymentId} FOR UPDATE`;
    const p = await tx.payment.findFirst({ where: { id: paymentId, organizationId }, select: { id: true, status: true, amountCents: true, refundedCents: true, provider: true, providerRef: true, refunds: { where: { status: "PENDING" }, select: { amountCents: true } } } });
    if (!p) throw new AppError(404, "NOT_FOUND", "Paiement introuvable.");
    if (p.status !== "SUCCEEDED" || !p.providerRef) throw new AppError(409, "NOT_REFUNDABLE", "Seul un paiement réussi se rembourse.");
    if (p.provider !== provider.name || !provider.configured) throw new AppError(409, "PROVIDER_CHANGED", "Le prestataire de ce paiement n'est plus configuré : remboursez-le depuis son espace.");
    const pending = p.refunds.reduce((s, r) => s + r.amountCents, 0);
    if (amountCents > refundable(p, pending)) throw new AppError(422, "REFUND_TOO_HIGH", "Le remboursement dépasse ce qui reste remboursable sur ce paiement.");
    const refund = await tx.paymentRefund.create({ data: { organizationId, paymentId, amountCents, reason, policy: opts.policy ?? null, actorId: opts.actorId }, select: { id: true } });
    return { refund, providerRef: p.providerRef };
  });
  let answer: { status: "SUCCEEDED" | "PENDING" | "FAILED"; providerRef?: string; failureReason?: string };
  try {
    answer = await provider.refund({ providerRef, refundId: refund.id, amountCents, currency: "MAD" });
  } catch (e) {
    answer = { status: "FAILED", failureReason: (e as Error).message };
  }
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "payments" WHERE "id" = ${paymentId} FOR UPDATE`;
    await tx.paymentRefund.update({
      where: { id: refund.id },
      data: { status: answer.status, providerRef: answer.providerRef ?? null, failureReason: answer.failureReason?.slice(0, 500) ?? null, completedAt: answer.status === "PENDING" ? null : new Date() },
    });
    if (answer.status === "SUCCEEDED") await refundSucceeded(tx, organizationId, paymentId, amountCents);
    await recordAudit(tx, {
      organizationId,
      actorId: opts.actorId,
      action: answer.status === "FAILED" ? "payment.refund_failed" : "payment.refunded",
      targetType: "payment",
      targetId: paymentId,
      details: { refundId: refund.id, amountCents, status: answer.status, policy: opts.policy ?? null, reasonLength: reason.length },
    });
  });
  if (answer.status === "SUCCEEDED" && opts.notify !== false) await notifyRefund(organizationId, refund.id);
  return { id: refund.id, status: answer.status };
}

/** A refund the provider confirmed: the payment's refunded total, the request back to unpaid when fully refunded, the journal. */
async function refundSucceeded(tx: Prisma.TransactionClient, organizationId: string, paymentId: string, amountCents: number) {
  const p = await tx.payment.update({ where: { id: paymentId }, data: { refundedCents: { increment: amountCents } }, select: { amountCents: true, refundedCents: true, serviceRequestId: true, residentRequestId: true } });
  if (p.refundedCents >= p.amountCents) {
    if (p.serviceRequestId) await tx.serviceRequest.updateMany({ where: { id: p.serviceRequestId, organizationId, paymentMethod: "ONLINE" }, data: { paymentMethod: null, paidAt: null, paidById: null } });
    if (p.residentRequestId) await tx.residentRequest.updateMany({ where: { id: p.residentRequestId, organizationId, paymentMethod: "ONLINE" }, data: { paymentMethod: null, paidAt: null, paidById: null } });
  }
  await syncPaymentFinance(tx, paymentId);
}

/** An associé's refund (Paiements → a payment): the caller checked the role (associé, double authentification). */
export async function refundPaymentAsAdmin(actor: Authorized, paymentId: string, amountCents: number, reason: string) {
  const p = await db.payment.findFirst({ where: { id: paymentId, organizationId: actor.organizationId }, select: { id: true, bookingId: true } });
  if (!p) throw new AppError(404, "NOT_FOUND", "Paiement introuvable.");
  const r = await issueRefund(actor.organizationId, p.id, amountCents, { reason, actorId: actor.user.id });
  if (p.bookingId) await keepOnCancelledBooking(actor.organizationId, p.bookingId, actor.user.id);
  return r;
}

/** What a booking's policy says now (or on its cancellation day): the refund still to make on the whole booking. */
export async function policyRefundFor(organizationId: string, bookingId: string, today?: string) {
  const b = await db.booking.findFirst({
    where: { id: bookingId, organizationId },
    select: { status: true, checkIn: true, cancelledAt: true, paymentPlan: true, payments: { select: { id: true, status: true, amountCents: true, refundedCents: true, paidAt: true } }, listing: { select: { place: { select: { timezone: true } } } } },
  });
  if (!b?.paymentPlan) return null;
  const tz = b.listing.place.timezone;
  const day = today ?? toISODate(todayInTimeZone(tz, b.cancelledAt?.getTime() ?? Date.now()));
  const tiers = normalizeTiers(b.paymentPlan.cancellationTiers) ?? [];
  const daysBefore = daysBeforeArrival(toISODate(b.checkIn), day);
  const r = cancellationRefund({ totalCents: b.paymentPlan.totalCents, paidNetCents: paidNet(b.payments), tiers, daysBefore });
  return { ...r, daysBefore, policy: b.paymentPlan.cancellationPolicy, payments: b.payments, cancelled: b.status === "CANCELLED" };
}

/** A guest's cancellation of a direct stay paid online: refund by the policy, keep the rest in the split. */
export async function refundOnGuestCancellation(organizationId: string, bookingId: string, opts: { today?: string } = {}): Promise<{ refundedCents: number; keptCents: number } | null> {
  const r = await policyRefundFor(organizationId, bookingId, opts.today);
  if (!r) return null;
  const order = [...r.payments].filter((p) => p.status === "SUCCEEDED").sort((a, b) => (b.paidAt?.getTime() ?? 0) - (a.paidAt?.getTime() ?? 0));
  const { allocations } = allocateRefund(order.map((p) => ({ id: p.id, refundableCents: refundable(p) })), r.refundCents);
  let refunded = 0;
  for (const a of allocations) {
    const res = await issueRefund(organizationId, a.id, a.amountCents, { reason: `Annulation par le voyageur ${r.daysBefore} jour(s) avant l'arrivée : ${r.refundBps / 100} % remboursé (politique ${r.policy}).`, actorId: null, policy: r.policy });
    if (res.status === "SUCCEEDED") refunded += a.amountCents;
  }
  await keepOnCancelledBooking(organizationId, bookingId, null);
  return { refundedCents: refunded, keptCents: r.keepCents };
}

const KEEP_NOTE = "Paiement en ligne : montant conservé après annulation (politique d'annulation).";

/**
 * A cancelled booking paid online: its split's gross = what was kept (paid − refunded), so the stay's revenue, the
 * commission and the owner's share follow (lot 6). Only when nobody typed another gross by hand.
 */
export async function keepOnCancelledBooking(organizationId: string, bookingId: string, actorId: string | null): Promise<void> {
  await db.$transaction(
    async (tx) => {
      const b = await tx.booking.findFirst({ where: { id: bookingId, organizationId }, select: { id: true, status: true, source: true, payments: { select: { status: true, amountCents: true, refundedCents: true } } } });
      if (!b || b.status !== "CANCELLED" || b.source !== "DIRECT") return;
      const kept = paidNet(b.payments);
      await syncBookingFinance(tx, b.id, { actorId, createAlways: true });
      const f = await tx.bookingFinance.findUnique({ where: { bookingId: b.id }, select: { grossOverrideCents: true, inputsNote: true } });
      if (!f || (f.grossOverrideCents !== null && f.inputsNote !== KEEP_NOTE)) return;
      const gross = kept > 0 ? kept : null;
      if (f.grossOverrideCents === gross) return;
      await tx.bookingFinance.update({ where: { bookingId: b.id }, data: { grossOverrideCents: gross, inputsNote: gross === null ? "" : KEEP_NOTE, inputsUpdatedAt: new Date(), inputsUpdatedById: actorId } });
      await syncBookingFinance(tx, b.id, { actorId });
    },
    { timeout: 30_000 },
  );
}
