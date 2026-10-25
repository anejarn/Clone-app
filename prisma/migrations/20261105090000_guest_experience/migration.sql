-- Lot 9b, the guest experience without an AI provider:
-- - « ventes au bon moment »: the organization's proposals by moment of the stay (upsell_settings), each proposal made
--   to a stay (upsell_offers) and the requests that answered it (service_requests.upsellOfferId / upsellVia); early
--   check-in and late check-out as catalogue services (services.stayAdjustment / stayAdjustMinutes), the preparation
--   time that decides whether they fit the cleaning schedule (organizations.upsellPrepMinutes), a home's opt-out
--   (listings.upsellEnabled);
-- - reviews: where they come from (site, guide, a platform typed in by the team), their stay, language and the team's
--   reply; the site's reviews keep their author, the others have none;
-- - the internal list of guests with a problem (guest_flags, Lot 9c): encrypted note, salted keys of the e-mail and
--   phone, retention in days (organizations.guestFlagRetentionDays).
-- CreateEnum
CREATE TYPE "ReviewSource" AS ENUM ('SITE', 'GUIDE', 'AIRBNB', 'BOOKING', 'AGODA', 'TRIPCOM', 'EXPEDIA', 'OTHER');

-- CreateEnum
CREATE TYPE "StayAdjustment" AS ENUM ('EARLY_CHECKIN', 'LATE_CHECKOUT');

-- CreateEnum
CREATE TYPE "UpsellVia" AS ENUM ('MESSAGE', 'GUIDE');

-- CreateEnum
CREATE TYPE "GuestFlagCategory" AS ENUM ('NON_PAYMENT', 'DAMAGE', 'NOISE_PARTY', 'HOUSE_RULES', 'BEHAVIOUR', 'FRAUD', 'OTHER');

-- AlterTable
ALTER TABLE "listings" ADD COLUMN     "upsellEnabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "guestFlagRetentionDays" INTEGER NOT NULL DEFAULT 730,
ADD COLUMN     "upsellPrepMinutes" INTEGER NOT NULL DEFAULT 180;

-- AlterTable
ALTER TABLE "reviews" ADD COLUMN     "bookingId" TEXT,
ADD COLUMN     "enteredById" TEXT,
ADD COLUMN     "locale" TEXT,
ADD COLUMN     "repliedAt" TIMESTAMP(3),
ADD COLUMN     "repliedById" TEXT,
ADD COLUMN     "reply" TEXT,
ADD COLUMN     "reviewerName" TEXT,
ADD COLUMN     "source" "ReviewSource" NOT NULL DEFAULT 'SITE',
ALTER COLUMN "authorId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "service_requests" ADD COLUMN     "upsellOfferId" TEXT,
ADD COLUMN     "upsellVia" "UpsellVia";

-- AlterTable
ALTER TABLE "services" ADD COLUMN     "stayAdjustMinutes" INTEGER,
ADD COLUMN     "stayAdjustment" "StayAdjustment";

-- CreateTable
CREATE TABLE "upsell_settings" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "trigger" "AutoMessageTrigger" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "serviceIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "upsell_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "upsell_offers" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "trigger" "AutoMessageTrigger" NOT NULL,
    "serviceIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "messageId" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "upsell_offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guest_flags" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "bookingId" TEXT,
    "category" "GuestFlagCategory" NOT NULL,
    "noteEnc" TEXT NOT NULL,
    "emailKey" TEXT,
    "phoneKey" TEXT,
    "incidentDate" DATE NOT NULL,
    "authorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guest_flags_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "upsell_settings_organizationId_trigger_key" ON "upsell_settings"("organizationId", "trigger");

-- CreateIndex
CREATE INDEX "upsell_offers_organizationId_createdAt_idx" ON "upsell_offers"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "upsell_offers_bookingId_trigger_key" ON "upsell_offers"("bookingId", "trigger");

-- CreateIndex
CREATE UNIQUE INDEX "upsell_offers_id_organizationId_key" ON "upsell_offers"("id", "organizationId");

-- CreateIndex
CREATE INDEX "guest_flags_organizationId_emailKey_idx" ON "guest_flags"("organizationId", "emailKey");

-- CreateIndex
CREATE INDEX "guest_flags_organizationId_phoneKey_idx" ON "guest_flags"("organizationId", "phoneKey");

-- CreateIndex
CREATE INDEX "guest_flags_organizationId_incidentDate_idx" ON "guest_flags"("organizationId", "incidentDate");

-- CreateIndex
CREATE INDEX "reviews_organizationId_createdAt_idx" ON "reviews"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "reviews_bookingId_source_key" ON "reviews"("bookingId", "source");

-- CreateIndex
CREATE INDEX "service_requests_upsellOfferId_idx" ON "service_requests"("upsellOfferId");

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_bookingId_organizationId_fkey" FOREIGN KEY ("bookingId", "organizationId") REFERENCES "bookings"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_upsellOfferId_organizationId_fkey" FOREIGN KEY ("upsellOfferId", "organizationId") REFERENCES "upsell_offers"("id", "organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "upsell_settings" ADD CONSTRAINT "upsell_settings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "upsell_offers" ADD CONSTRAINT "upsell_offers_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "upsell_offers" ADD CONSTRAINT "upsell_offers_bookingId_organizationId_fkey" FOREIGN KEY ("bookingId", "organizationId") REFERENCES "bookings"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "guest_flags" ADD CONSTRAINT "guest_flags_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_flags" ADD CONSTRAINT "guest_flags_bookingId_organizationId_fkey" FOREIGN KEY ("bookingId", "organizationId") REFERENCES "bookings"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;


-- Hand-written rules.
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_upsell_prep_check" CHECK ("upsellPrepMinutes" BETWEEN 30 AND 720);
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_guest_flag_retention_check" CHECK ("guestFlagRetentionDays" BETWEEN 30 AND 3650);

-- Who wrote a review: the site's guest (an account), the guest of a stay from the guide (no account), or the associé
-- who typed a platform's review.
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_source_check" CHECK (CASE "source"
    WHEN 'SITE' THEN "authorId" IS NOT NULL AND "enteredById" IS NULL
    WHEN 'GUIDE' THEN "bookingId" IS NOT NULL AND "authorId" IS NULL AND "enteredById" IS NULL
    ELSE "authorId" IS NULL AND "enteredById" IS NOT NULL
  END);
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_text_check" CHECK (
  char_length("body") <= 2000
  AND ("reviewerName" IS NULL OR char_length("reviewerName") BETWEEN 1 AND 80)
  AND ("locale" IS NULL OR "locale" ~ '^[a-z]{2}$'));
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_reply_check" CHECK (
  ("reply" IS NULL AND "repliedAt" IS NULL AND "repliedById" IS NULL)
  OR ("reply" IS NOT NULL AND char_length(btrim("reply")) BETWEEN 1 AND 2000 AND "repliedAt" IS NOT NULL AND "repliedById" IS NOT NULL));

-- A review's stay is a guest stay of the same home (never an owner block).
CREATE FUNCTION "reviews_booking_check"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."bookingId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "bookings" b WHERE b."id" = NEW."bookingId" AND b."listingId" = NEW."listingId" AND b."source" <> 'OWNER'
  ) THEN
    RAISE EXCEPTION 'reviews_booking_check: the stay must be a guest stay of the review''s home';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "reviews_booking_check" BEFORE INSERT OR UPDATE OF "bookingId", "listingId" ON "reviews"
  FOR EACH ROW EXECUTE FUNCTION "reviews_booking_check"();

-- Early check-in / late check-out services: both fields or none, 30 minutes to 12 hours, a single unit or trip.
ALTER TABLE "services" ADD CONSTRAINT "services_stay_adjust_check" CHECK (
  ("stayAdjustment" IS NULL AND "stayAdjustMinutes" IS NULL)
  OR ("stayAdjustment" IS NOT NULL AND "stayAdjustMinutes" BETWEEN 30 AND 720 AND "pricingModel" IN ('PER_UNIT', 'PER_TRIP')));

-- A request answers a proposal of its own stay, with how it came.
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_upsell_check" CHECK (("upsellOfferId" IS NULL) = ("upsellVia" IS NULL));
CREATE FUNCTION "service_requests_upsell_booking_check"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."upsellOfferId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "upsell_offers" o WHERE o."id" = NEW."upsellOfferId" AND o."bookingId" = NEW."bookingId"
  ) THEN
    RAISE EXCEPTION 'service_requests_upsell_booking_check: the proposal belongs to another stay';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "service_requests_upsell_booking_check" BEFORE INSERT OR UPDATE OF "upsellOfferId", "bookingId" ON "service_requests"
  FOR EACH ROW EXECUTE FUNCTION "service_requests_upsell_booking_check"();

-- Proposals: never after the stay (the day-after review request proposes nothing), at most 20 services, sent with a
-- message or not at all.
ALTER TABLE "upsell_settings" ADD CONSTRAINT "upsell_settings_trigger_check" CHECK ("trigger" <> 'AFTER_DEPARTURE_1D' AND cardinality("serviceIds") <= 20);
ALTER TABLE "upsell_offers" ADD CONSTRAINT "upsell_offers_check" CHECK (
  "trigger" <> 'AFTER_DEPARTURE_1D' AND cardinality("serviceIds") BETWEEN 1 AND 20 AND ("messageId" IS NULL) = ("sentAt" IS NULL));
CREATE FUNCTION "upsell_offers_booking_check"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "bookings" b WHERE b."id" = NEW."bookingId" AND b."source" = 'OWNER') THEN
    RAISE EXCEPTION 'upsell_offers_booking_check: no proposal for an owner block';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "upsell_offers_booking_check" BEFORE INSERT OR UPDATE OF "bookingId" ON "upsell_offers"
  FOR EACH ROW EXECUTE FUNCTION "upsell_offers_booking_check"();

-- Guests with a problem: the note only ever encrypted, at least one key, keys in their salted-hash shape.
ALTER TABLE "guest_flags" ADD CONSTRAINT "guest_flags_note_check" CHECK ("noteEnc" ~ '^v1\.[0-9a-f]{8}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]+$');
ALTER TABLE "guest_flags" ADD CONSTRAINT "guest_flags_keys_check" CHECK (
  ("emailKey" IS NOT NULL OR "phoneKey" IS NOT NULL)
  AND ("emailKey" IS NULL OR "emailKey" ~ '^email:[0-9a-f]{64}$')
  AND ("phoneKey" IS NULL OR "phoneKey" ~ '^phone:[0-9a-f]{64}$'));
