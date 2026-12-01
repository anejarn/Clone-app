-- ---------- V2-1 — paiement en ligne ----------
-- Online payment behind a provider-agnostic adapter (lib/payments/): the organization's parameters (payment_settings),
-- a direct booking's payment plan (booking_payment_plans: deposit, balance due day, cancellation policy, snapshots),
-- the payments (never any card data: the provider's reference, status, amount, a method label), their refunds, and every
-- provider callback received (payment_events: idempotency). A home may override the organization's payment mode and
-- cancellation policy (listings.paymentMode / cancellationPolicy). The journal gets the payments' cash movements
-- (financial_entries.paymentId; kinds PAYMENT, PAYMENT_REFUND; accounts PAYMENT_RECEIVED, PAYMENT_REFUNDED,
-- PAYMENT_FEE) and conciergerie / resident requests the method ONLINE. The new enum values are used from the next
-- migration on (usable once committed). Amounts are centimes of dirham, percentages basis points.
-- CreateEnum
CREATE TYPE "PaymentMode" AS ENUM ('NONE', 'DEPOSIT', 'FULL');

-- CreateEnum
CREATE TYPE "CancellationPolicy" AS ENUM ('FLEXIBLE', 'MODERATE', 'STRICT');

-- CreateEnum
CREATE TYPE "PaymentPurpose" AS ENUM ('BOOKING', 'SERVICE', 'RESIDENT');

-- CreateEnum
CREATE TYPE "PaymentPart" AS ENUM ('DEPOSIT', 'BALANCE', 'FULL');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "PaymentRefundStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "PaymentEventOutcome" AS ENUM ('APPLIED', 'DUPLICATE', 'IGNORED', 'REJECTED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LedgerAccount" ADD VALUE 'PAYMENT_RECEIVED';
ALTER TYPE "LedgerAccount" ADD VALUE 'PAYMENT_REFUNDED';
ALTER TYPE "LedgerAccount" ADD VALUE 'PAYMENT_FEE';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LedgerKind" ADD VALUE 'PAYMENT';
ALTER TYPE "LedgerKind" ADD VALUE 'PAYMENT_REFUND';

-- AlterEnum
ALTER TYPE "ServicePaymentMethod" ADD VALUE 'ONLINE';

-- AlterTable
ALTER TABLE "financial_entries" ADD COLUMN     "paymentId" TEXT;

-- AlterTable
ALTER TABLE "listings" ADD COLUMN     "cancellationPolicy" "CancellationPolicy",
ADD COLUMN     "paymentMode" "PaymentMode";

-- CreateTable
CREATE TABLE "payment_settings" (
    "organizationId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "bookingMode" "PaymentMode" NOT NULL DEFAULT 'DEPOSIT',
    "depositBps" INTEGER NOT NULL DEFAULT 3000,
    "balanceDueDays" INTEGER NOT NULL DEFAULT 14,
    "requireForConfirmation" BOOLEAN NOT NULL DEFAULT true,
    "servicesEnabled" BOOLEAN NOT NULL DEFAULT true,
    "residentEnabled" BOOLEAN NOT NULL DEFAULT true,
    "feeBps" INTEGER NOT NULL DEFAULT 0,
    "feeFixedCents" INTEGER NOT NULL DEFAULT 0,
    "displayCurrencies" TEXT[] DEFAULT ARRAY['EUR']::TEXT[],
    "cancellationDefault" "CancellationPolicy" NOT NULL DEFAULT 'MODERATE',
    "cancellationTiers" JSONB NOT NULL DEFAULT '{"FLEXIBLE":[{"days":1,"refundBps":10000}],"MODERATE":[{"days":5,"refundBps":10000},{"days":1,"refundBps":5000}],"STRICT":[{"days":14,"refundBps":10000},{"days":7,"refundBps":5000}]}',
    "checkoutMinutes" INTEGER NOT NULL DEFAULT 30,
    "balanceReminderDays" INTEGER NOT NULL DEFAULT 3,
    "receiptPrefix" TEXT NOT NULL DEFAULT 'RC-',
    "nextReceiptNumber" INTEGER NOT NULL DEFAULT 1,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_settings_pkey" PRIMARY KEY ("organizationId")
);

-- CreateTable
CREATE TABLE "booking_payment_plans" (
    "bookingId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "mode" "PaymentMode" NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "depositCents" INTEGER NOT NULL,
    "balanceDueOn" DATE,
    "cancellationPolicy" "CancellationPolicy" NOT NULL,
    "cancellationTiers" JSONB NOT NULL,
    "balanceReminderAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_payment_plans_pkey" PRIMARY KEY ("bookingId")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "purpose" "PaymentPurpose" NOT NULL,
    "part" "PaymentPart",
    "bookingId" TEXT,
    "serviceRequestId" TEXT,
    "residentRequestId" TEXT,
    "payerId" TEXT,
    "payerEmail" TEXT,
    "payerName" TEXT NOT NULL DEFAULT '',
    "locale" TEXT NOT NULL DEFAULT 'fr',
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'MAD',
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "provider" TEXT NOT NULL,
    "providerRef" TEXT,
    "methodLabel" TEXT NOT NULL DEFAULT '',
    "feeCents" INTEGER NOT NULL DEFAULT 0,
    "refundedCents" INTEGER NOT NULL DEFAULT 0,
    "draft" JSONB,
    "returnKeyHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "anomaly" TEXT,
    "receiptNumber" INTEGER,
    "receiptSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_refunds" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "status" "PaymentRefundStatus" NOT NULL DEFAULT 'PENDING',
    "reason" TEXT NOT NULL,
    "policy" "CancellationPolicy",
    "providerRef" TEXT,
    "actorId" TEXT,
    "failureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "payment_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_events" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "providerRef" TEXT NOT NULL,
    "paymentId" TEXT,
    "status" TEXT NOT NULL,
    "amountCents" INTEGER,
    "currency" TEXT,
    "outcome" "PaymentEventOutcome" NOT NULL,
    "reason" TEXT,
    "payloadSha256" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "booking_payment_plans_organizationId_balanceDueOn_idx" ON "booking_payment_plans"("organizationId", "balanceDueOn");

-- CreateIndex
CREATE UNIQUE INDEX "booking_payment_plans_bookingId_organizationId_key" ON "booking_payment_plans"("bookingId", "organizationId");

-- CreateIndex
CREATE INDEX "payments_organizationId_status_createdAt_idx" ON "payments"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "payments_bookingId_idx" ON "payments"("bookingId");

-- CreateIndex
CREATE INDEX "payments_serviceRequestId_idx" ON "payments"("serviceRequestId");

-- CreateIndex
CREATE INDEX "payments_residentRequestId_idx" ON "payments"("residentRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "payments_id_organizationId_key" ON "payments"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "payments_provider_providerRef_key" ON "payments"("provider", "providerRef");

-- CreateIndex
CREATE UNIQUE INDEX "payments_organizationId_receiptNumber_key" ON "payments"("organizationId", "receiptNumber");

-- CreateIndex
CREATE INDEX "payment_refunds_paymentId_idx" ON "payment_refunds"("paymentId");

-- CreateIndex
CREATE INDEX "payment_refunds_organizationId_createdAt_idx" ON "payment_refunds"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "payment_events_organizationId_receivedAt_idx" ON "payment_events"("organizationId", "receivedAt");

-- CreateIndex
CREATE INDEX "payment_events_paymentId_idx" ON "payment_events"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_events_provider_eventId_key" ON "payment_events"("provider", "eventId");

-- CreateIndex
CREATE INDEX "financial_entries_paymentId_idx" ON "financial_entries"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "service_requests_id_organizationId_key" ON "service_requests"("id", "organizationId");

-- AddForeignKey
ALTER TABLE "payment_settings" ADD CONSTRAINT "payment_settings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_payment_plans" ADD CONSTRAINT "booking_payment_plans_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_payment_plans" ADD CONSTRAINT "booking_payment_plans_bookingId_organizationId_fkey" FOREIGN KEY ("bookingId", "organizationId") REFERENCES "bookings"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_bookingId_organizationId_fkey" FOREIGN KEY ("bookingId", "organizationId") REFERENCES "bookings"("id", "organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_serviceRequestId_organizationId_fkey" FOREIGN KEY ("serviceRequestId", "organizationId") REFERENCES "service_requests"("id", "organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_residentRequestId_organizationId_fkey" FOREIGN KEY ("residentRequestId", "organizationId") REFERENCES "resident_requests"("id", "organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_paymentId_organizationId_fkey" FOREIGN KEY ("paymentId", "organizationId") REFERENCES "payments"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Row-level security (as in 20261128090000_deploy_health_rls).
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'sigma_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "payment_settings", "booking_payment_plans", "payments", "payment_refunds", "payment_events" TO sigma_app';
  END IF;
END $$;

ALTER TABLE "payment_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "payment_settings"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "booking_payment_plans" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "booking_payment_plans"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "payments"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "payment_refunds" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "payment_refunds"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

-- A callback naming an unknown payment has no organization: written on the owner role only (lib/server/payments/
-- callback.ts), never visible to an organization.
ALTER TABLE "payment_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "payment_events"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());
