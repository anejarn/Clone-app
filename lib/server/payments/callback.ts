import "server-only";
import { providerFee } from "@/lib/payments/amounts";
import { PaymentError, paymentsProvider, type ProviderEvent } from "@/lib/payments";
import { syncPaymentFinance } from "@/lib/finance/post";
import type { Prisma } from "@/lib/generated/prisma/client";
import { recordAudit } from "../audit";
import { bookStayInTx, isOverlapViolation } from "../bookings";
import { db } from "../db";
import { runAsSystem, runInOrganization } from "../db-scope";
import { AppError } from "../errors";
import { sendGuideOnBooking } from "../guide/send";
import type { BookingDraft } from "./checkout";
import { savePlan } from "./checkout";
import { sha256Hex } from "./keys";
import { notifyDatesTaken, sendReceipt } from "./notify";
import { issueRefund } from "./refunds";
import { paymentSettings } from "./settings";

/**
 * V2-1: a provider's callback (POST /api/payments/callback/<provider>, or the simulated bank's own call), applied once.
 *
 * 1. The adapter checks the origin and the signature (lib/payments/*): anything else is refused, nothing applied.
 * 2. The payment is found by (provider, provider reference) — before any organization is known, on the owner role
 *    (documented bypass, docs/DEPLOIEMENT.md) — then everything runs confined to the payment's organization.
 * 3. In one transaction: the event is recorded (payment_events: (provider, eventId) unique — the same event twice is a
 *    DUPLICATE and changes nothing), the payment row is locked, the amount and currency are checked against the
 *    expected payment (a mismatch is REJECTED and flagged AMOUNT_MISMATCH: never confirmed), then the status moves:
 *    success → SUCCEEDED with its receipt number (sequential per organization) and the provider's fee, the conciergerie
 *    or resident request marked paid ONLINE, the journal posted (lib/finance/post.ts syncPaymentFinance, idempotent).
 *    A failure after a success is ignored; a success after a failure, a cancel or an expiry is honoured (the money was
 *    taken).
 * 4. After it: a booking that waited for its payment is created (finalizeBookingPayment; dates taken meanwhile → full
 *    automatic refund, the guest is told), the receipt is e-mailed.
 */

export type CallbackOutcome = "APPLIED" | "DUPLICATE" | "IGNORED" | "REJECTED" | "BAD_SIGNATURE" | "UNKNOWN_PROVIDER" | "UNKNOWN_PAYMENT";

export interface CallbackResult {
  outcome: CallbackOutcome;
  status: number;
  body: string;
  contentType: string;
  paymentId?: string;
}

export async function processCallback(providerName: string, rawBody: string, headers: Headers, selfOrigin: string, now = new Date()): Promise<CallbackResult> {
  const provider = paymentsProvider();
  if (provider.name !== providerName || !provider.configured) return { outcome: "UNKNOWN_PROVIDER", status: 404, body: JSON.stringify({ ok: false }), contentType: "application/json" };
  let event: ProviderEvent;
  try {
    event = provider.verifyCallback({ rawBody, headers, selfOrigin, now });
  } catch (e) {
    if (!(e instanceof PaymentError)) throw e;
    const ack = provider.acknowledge(false);
    return { outcome: "BAD_SIGNATURE", ...ack, status: e.code === "BAD_ORIGIN" ? 403 : e.code === "BAD_REQUEST" ? 400 : 401 };
  }
  const payloadSha256 = sha256Hex(rawBody);
  const found = await runAsSystem("payment callback: the payment's organization", () =>
    db.payment.findUnique({ where: { provider_providerRef: { provider: provider.name, providerRef: event.providerRef } }, select: { id: true, organizationId: true } }),
  );
  if (!found) {
    await runAsSystem("payment callback: unknown payment", () =>
      db.paymentEvent.createMany({
        data: [{ provider: provider.name, eventId: event.eventId, providerRef: event.providerRef, status: event.status, amountCents: event.amountCents, currency: event.currency.slice(0, 3).toUpperCase(), outcome: "REJECTED", reason: "UNKNOWN_PAYMENT", payloadSha256 }],
        skipDuplicates: true,
      }),
    );
    console.warn(`[payments] callback for an unknown payment (${provider.name}): rejected`);
    return { outcome: "UNKNOWN_PAYMENT", ...provider.acknowledge(false), status: 404 };
  }
  const outcome = await runInOrganization(found.organizationId, () => applyEvent(found.organizationId, found.id, provider.name, event, payloadSha256));
  const ack = provider.acknowledge(outcome !== "REJECTED");
  return { outcome, ...ack, paymentId: found.id };
}

const CURRENCY_RE = /^[A-Z]{3}$/;

/** Applies a verified event to its payment (see processCallback). Exported for the tests and the return page. */
export async function applyEvent(organizationId: string, paymentId: string, providerName: string, event: ProviderEvent, payloadSha256: string): Promise<"APPLIED" | "DUPLICATE" | "IGNORED" | "REJECTED"> {
  const result = await db.$transaction(
    async (tx) => {
      const inserted = await tx.paymentEvent.createMany({
        data: [{ organizationId, paymentId, provider: providerName, eventId: event.eventId, providerRef: event.providerRef, status: event.status, amountCents: event.amountCents, currency: CURRENCY_RE.test(event.currency) ? event.currency : null, outcome: "APPLIED", payloadSha256 }],
        skipDuplicates: true,
      });
      if (inserted.count === 0) return { outcome: "DUPLICATE" as const, succeeded: false };
      await tx.$queryRaw`SELECT "id" FROM "payments" WHERE "id" = ${paymentId} FOR UPDATE`;
      const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
      const mark = async (outcome: "APPLIED" | "IGNORED" | "REJECTED", reason?: string) => {
        await tx.paymentEvent.updateMany({ where: { provider: providerName, eventId: event.eventId }, data: { outcome, reason: reason ?? null } });
        return outcome;
      };
      if (event.amountCents !== p.amountCents || event.currency !== p.currency) {
        await tx.payment.update({ where: { id: p.id }, data: { anomaly: "AMOUNT_MISMATCH" } });
        await recordAudit(tx, { organizationId, actorId: null, action: "payment.rejected", targetType: "payment", targetId: p.id, details: { reason: "AMOUNT_MISMATCH", expected: p.amountCents, received: event.amountCents, currency: event.currency.slice(0, 3) } });
        return { outcome: await mark("REJECTED", "AMOUNT_MISMATCH"), succeeded: false };
      }
      if (p.status === "SUCCEEDED") return { outcome: await mark("IGNORED", event.status === "SUCCEEDED" ? "ALREADY_SUCCEEDED" : "AFTER_SUCCESS"), succeeded: false };
      if (event.status !== "SUCCEEDED") {
        if (p.status !== "PENDING" && p.status !== "EXPIRED") return { outcome: await mark("IGNORED", "ALREADY_ENDED"), succeeded: false };
        await tx.payment.update({ where: { id: p.id }, data: { status: event.status, endedAt: new Date(), failureReason: event.failureReason?.slice(0, 500) ?? null } });
        await recordAudit(tx, { organizationId, actorId: null, action: "payment.failed", targetType: "payment", targetId: p.id, details: { status: event.status, amountCents: p.amountCents } });
        return { outcome: await mark("APPLIED"), succeeded: false };
      }
      // Success: receipt number, fee, the request paid, the journal.
      const settings = await paymentSettings(organizationId, tx);
      await tx.paymentSettings.upsert({ where: { organizationId }, create: { organizationId }, update: {} });
      const [{ n }] = await tx.$queryRaw<{ n: number }[]>`UPDATE "payment_settings" SET "nextReceiptNumber" = "nextReceiptNumber" + 1 WHERE "organizationId" = ${organizationId} RETURNING "nextReceiptNumber" - 1 AS n`;
      const now = new Date();
      let anomaly: string | null = p.anomaly;
      if (p.serviceRequestId) {
        const r = await tx.serviceRequest.findUniqueOrThrow({ where: { id: p.serviceRequestId }, select: { status: true, paidAt: true } });
        if (r.paidAt) anomaly = "ALREADY_PAID";
        else if (r.status === "CONFIRMED" || r.status === "DONE") await tx.serviceRequest.update({ where: { id: p.serviceRequestId }, data: { paymentMethod: "ONLINE", paidAt: now, paidById: null } });
        else anomaly = "REQUEST_CLOSED";
      }
      if (p.residentRequestId) {
        const r = await tx.residentRequest.findUniqueOrThrow({ where: { id: p.residentRequestId }, select: { status: true, paidAt: true } });
        if (r.paidAt) anomaly = "ALREADY_PAID";
        else if (["ACCEPTED", "SCHEDULED", "DONE"].includes(r.status)) await tx.residentRequest.update({ where: { id: p.residentRequestId }, data: { paymentMethod: "ONLINE", paidAt: now, paidById: null } });
        else anomaly = "REQUEST_CLOSED";
      }
      await tx.payment.update({
        where: { id: p.id },
        data: {
          status: "SUCCEEDED",
          paidAt: now,
          endedAt: now,
          failureReason: null,
          methodLabel: (event.methodLabel ?? "").slice(0, 80),
          feeCents: providerFee(p.amountCents, settings.feeBps, settings.feeFixedCents),
          receiptNumber: Number(n),
          anomaly,
        },
      });
      await syncPaymentFinance(tx, p.id);
      await recordAudit(tx, { organizationId, actorId: null, action: "payment.succeeded", targetType: "payment", targetId: p.id, details: { amountCents: p.amountCents, purpose: p.purpose, part: p.part, receiptNumber: Number(n), ...(anomaly && { anomaly }) } });
      return { outcome: await mark("APPLIED"), succeeded: true };
    },
    { timeout: 30_000 },
  );
  if (result.succeeded) await afterSuccess(organizationId, paymentId);
  return result.outcome;
}

/** After a success: create the booking that waited for it, then e-mail the receipt. Never throws. */
export async function afterSuccess(organizationId: string, paymentId: string): Promise<void> {
  try {
    await finalizeBookingPayment(organizationId, paymentId);
  } catch (e) {
    console.error(`[payments] finalization of ${paymentId}: ${(e as Error).message}`);
  }
  await sendReceipt(organizationId, paymentId);
}

/**
 * A succeeded BOOKING payment carrying a draft: the booking is created now, at the price paid (bookStayInTx with the
 * snapshot), with its plan; the welcome guide is sent. Idempotent (the payment row is locked; a payment that already
 * has its booking, or an anomaly, is left as it is). Dates taken meanwhile (another booking, an iCal import), or a stay
 * no longer bookable: the payment is flagged DATES_TAKEN and refunded in full automatically, the guest is told.
 */
export async function finalizeBookingPayment(organizationId: string, paymentId: string): Promise<{ bookingId: string | null; refunded: boolean }> {
  let bookingId: string | null = null;
  try {
    bookingId = await db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "payments" WHERE "id" = ${paymentId} FOR UPDATE`;
        const p = await tx.payment.findFirst({ where: { id: paymentId, organizationId }, select: { id: true, status: true, purpose: true, bookingId: true, anomaly: true, draft: true } });
        if (!p || p.purpose !== "BOOKING" || p.status !== "SUCCEEDED" || p.bookingId || p.anomaly || !p.draft) return null;
        const d = p.draft as unknown as BookingDraft;
        const b = await bookStayInTx(tx, organizationId, d.guestId, d.input, { snapshot: d.snapshot });
        await savePlan(tx, organizationId, b.id, d.plan, d.policy, d.tiers);
        await tx.payment.update({ where: { id: p.id }, data: { bookingId: b.id } });
        await syncPaymentFinance(tx, p.id);
        await recordAudit(tx, { organizationId, actorId: null, action: "payment.booking_created", targetType: "payment", targetId: p.id, details: { bookingId: b.id } });
        return b.id;
      },
      { timeout: 30_000 },
    );
  } catch (e) {
    if (!(e instanceof AppError) && !isOverlapViolation(e)) throw e;
    const flagged = await db.$transaction(async (tx) => {
      const r = await tx.payment.updateMany({ where: { id: paymentId, organizationId, bookingId: null, anomaly: null, status: "SUCCEEDED" }, data: { anomaly: "DATES_TAKEN" } });
      if (r.count) await recordAudit(tx, { organizationId, actorId: null, action: "payment.dates_taken", targetType: "payment", targetId: paymentId, details: { reason: e instanceof AppError ? e.code : "OVERLAP" } });
      return r.count > 0;
    });
    if (!flagged) return { bookingId: null, refunded: false };
    const p = await db.payment.findFirstOrThrow({ where: { id: paymentId, organizationId }, select: { amountCents: true, refundedCents: true } });
    await issueRefund(organizationId, paymentId, p.amountCents - p.refundedCents, { reason: "Dates plus disponibles au moment du paiement : remboursement intégral automatique.", actorId: null, notify: false });
    await notifyDatesTaken(organizationId, paymentId);
    return { bookingId: null, refunded: true };
  }
  if (bookingId) await sendGuideOnBooking(organizationId, bookingId);
  return { bookingId, refunded: false };
}

/** Prisma's JSON type for a draft (tests). */
export type DraftJson = Prisma.JsonValue;
