-- ---------- V2-1 — paiement en ligne: rules (hand-written) ----------
-- Separate from 20261210090000_online_payments, which added the enum values PAYMENT, PAYMENT_REFUND,
-- PAYMENT_RECEIVED, PAYMENT_REFUNDED, PAYMENT_FEE and ONLINE (usable once committed). Amounts are centimes of dirham,
-- percentages basis points; the bounds are those of lib/payments/settings.ts.

-- The organization's parameters.
ALTER TABLE "payment_settings" ADD CONSTRAINT "payment_settings_check" CHECK (
  "depositBps" BETWEEN 100 AND 10000
  AND "balanceDueDays" BETWEEN 0 AND 90
  AND "feeBps" BETWEEN 0 AND 2000
  AND "feeFixedCents" BETWEEN 0 AND 100000
  AND "checkoutMinutes" BETWEEN 5 AND 1440
  AND "balanceReminderDays" BETWEEN 0 AND 30
  AND "nextReceiptNumber" >= 1
  AND "receiptPrefix" ~ '^[A-Z0-9-]{0,12}$'
  AND jsonb_typeof("cancellationTiers") = 'object'
  AND "displayCurrencies" IS NOT NULL
  AND "displayCurrencies" <@ ARRAY['EUR', 'GBP', 'USD']::TEXT[]
);

-- A booking's plan: something to pay online; a deposit at most the total (the whole total for FULL).
ALTER TABLE "booking_payment_plans" ADD CONSTRAINT "booking_payment_plans_check" CHECK (
  "mode" <> 'NONE'
  AND "totalCents" > 0
  AND "depositCents" BETWEEN 1 AND "totalCents"
  AND ("mode" <> 'FULL' OR "depositCents" = "totalCents")
  AND jsonb_typeof("cancellationTiers") = 'array'
);

-- A payment: positive amount in MAD; one target matching its purpose (a booking payment names its booking or carries
-- the draft that will create it); paid exactly when SUCCEEDED, with its receipt number; refunds and the fee never more
-- than the amount; no card data has anywhere to go (bounded labels only).
ALTER TABLE "payments" ADD CONSTRAINT "payments_check" CHECK (
  "amountCents" BETWEEN 1 AND 100000000
  AND "currency" = 'MAD'
  AND "feeCents" BETWEEN 0 AND "amountCents"
  AND "refundedCents" BETWEEN 0 AND "amountCents"
  AND ("refundedCents" = 0 OR "status" = 'SUCCEEDED')
  AND (
    ("purpose" = 'BOOKING' AND "part" IS NOT NULL AND ("bookingId" IS NOT NULL OR "draft" IS NOT NULL) AND "serviceRequestId" IS NULL AND "residentRequestId" IS NULL)
    OR ("purpose" = 'SERVICE' AND "part" IS NULL AND "draft" IS NULL AND "serviceRequestId" IS NOT NULL AND "bookingId" IS NULL AND "residentRequestId" IS NULL)
    OR ("purpose" = 'RESIDENT' AND "part" IS NULL AND "draft" IS NULL AND "residentRequestId" IS NOT NULL AND "bookingId" IS NULL AND "serviceRequestId" IS NULL)
  )
  AND ("status" = 'SUCCEEDED') = ("paidAt" IS NOT NULL)
  AND ("status" = 'SUCCEEDED') = ("receiptNumber" IS NOT NULL)
  AND ("receiptNumber" IS NULL OR "receiptNumber" >= 1)
  AND ("status" = 'PENDING' OR "endedAt" IS NOT NULL)
  AND "provider" ~ '^[a-z0-9_-]{1,32}$'
  AND ("providerRef" IS NULL OR char_length("providerRef") BETWEEN 1 AND 200)
  AND "locale" ~ '^[a-z]{2}$'
  AND "returnKeyHash" ~ '^[0-9a-f]{64}$'
  AND char_length("methodLabel") <= 80
  AND char_length("payerName") <= 200
  AND ("payerEmail" IS NULL OR char_length("payerEmail") <= 320)
  AND ("failureReason" IS NULL OR char_length("failureReason") <= 500)
  AND ("anomaly" IS NULL OR char_length("anomaly") <= 80)
  AND ("draft" IS NULL OR jsonb_typeof("draft") = 'object')
);

-- A refund: positive, with its reason; finished exactly when no longer PENDING.
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_check" CHECK (
  "amountCents" BETWEEN 1 AND 100000000
  AND char_length(btrim("reason")) BETWEEN 1 AND 500
  AND ("status" = 'PENDING') = ("completedAt" IS NULL)
  AND ("providerRef" IS NULL OR char_length("providerRef") BETWEEN 1 AND 200)
  AND ("failureReason" IS NULL OR char_length("failureReason") <= 500)
);

ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_check" CHECK (
  "provider" ~ '^[a-z0-9_-]{1,32}$'
  AND char_length("eventId") BETWEEN 1 AND 200
  AND char_length("providerRef") BETWEEN 1 AND 200
  AND char_length("status") BETWEEN 1 AND 40
  AND ("currency" IS NULL OR "currency" ~ '^[A-Z]{3}$')
  AND ("reason" IS NULL OR char_length("reason") <= 200)
  AND "payloadSha256" ~ '^[0-9a-f]{64}$'
  AND ("organizationId" IS NULL) = ("paymentId" IS NULL)
);

-- The journal: a payment's entries are PAYMENT (received, fee) or PAYMENT_REFUND (refunded), always with their payment,
-- never for an owner (cash movements don't change an owner's net); the three accounts are used by them only.
ALTER TABLE "financial_entries" ADD CONSTRAINT "financial_entries_payment_check" CHECK (
  ("kind" IN ('PAYMENT', 'PAYMENT_REFUND')) = ("paymentId" IS NOT NULL)
  AND ("kind" <> 'PAYMENT' OR "account" IN ('PAYMENT_RECEIVED', 'PAYMENT_FEE'))
  AND ("kind" <> 'PAYMENT_REFUND' OR "account" = 'PAYMENT_REFUNDED')
  AND ("account" NOT IN ('PAYMENT_RECEIVED', 'PAYMENT_REFUNDED', 'PAYMENT_FEE') OR "kind" IN ('PAYMENT', 'PAYMENT_REFUND'))
  AND ("paymentId" IS NULL OR "ownerId" IS NULL)
);

-- A resident's request paid online may be paid once its devis is accepted (ACCEPTED, SCHEDULED) — a payment recorded by
-- hand still only once DONE (resident_requests_fields_check of 20261208090100_resident_services_rules, same rules
-- otherwise).
ALTER TABLE "resident_requests" DROP CONSTRAINT "resident_requests_fields_check";
ALTER TABLE "resident_requests" ADD CONSTRAINT "resident_requests_fields_check" CHECK (
  char_length(btrim("title")) BETWEEN 1 AND 160
  AND char_length("description") <= 4000
  AND char_length("workNote") <= 4000
  AND char_length("internalNote") <= 2000
  AND ("cancelReason" IS NULL OR char_length("cancelReason") <= 500)
  AND "quantity" BETWEEN 1 AND 50
  AND ("startMinutes" IS NULL OR "startMinutes" BETWEEN 0 AND 1439)
  AND ("endMinutes" IS NULL OR ("startMinutes" IS NOT NULL AND "endMinutes" > "startMinutes" AND "endMinutes" <= 1440))
  AND ("kind" = 'MONITORING') = ("planId" IS NOT NULL)
  AND ("paidAt" IS NULL) = ("paymentMethod" IS NULL)
  AND ("paidAt" IS NULL OR "status" = 'DONE' OR ("paymentMethod" = 'ONLINE' AND "status" IN ('ACCEPTED', 'SCHEDULED')))
  AND "locale" IN ('fr', 'ar', 'en', 'es')
);
