-- ---------- V2-4 (prix dynamique avancé) and V2-3 (site de réservation directe) ----------
-- V2-4: the price journal (revenue_price_changes) now holds every price change: a night's revenue price, a home's base
-- price (LISTING) or a season / event of Prix (RULE), with its reason and source; market observations; the external
-- pricing tool (token on organizations, revenue_listings.externalPricing); the market signal's weight.
-- V2-3: neighbourhood pages' texts, promo codes and their use by direct bookings (bookings.discountCents).
-- The new enum values (MANUAL, IMPORT) are used from the next migration on (usable once committed).
-- CreateEnum
CREATE TYPE "PriceChangeTarget" AS ENUM ('NIGHT', 'LISTING', 'RULE');

-- CreateEnum
CREATE TYPE "PromoKind" AS ENUM ('PERCENT', 'FIXED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "RevenueChangeOrigin" ADD VALUE 'MANUAL';
ALTER TYPE "RevenueChangeOrigin" ADD VALUE 'IMPORT';

-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "discountCents" INTEGER;

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "pricingToolName" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "pricingToolTokenEnc" TEXT,
ADD COLUMN     "pricingToolTokenHash" TEXT,
ADD COLUMN     "pricingToolTokenIssuedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "revenue_listings" ADD COLUMN     "externalPricing" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "revenue_price_changes" ADD COLUMN     "afterData" JSONB,
ADD COLUMN     "beforeData" JSONB,
ADD COLUMN     "reason" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "ruleId" TEXT,
ADD COLUMN     "source" TEXT,
ADD COLUMN     "target" "PriceChangeTarget" NOT NULL DEFAULT 'NIGHT',
ADD COLUMN     "undoOfBatchId" TEXT,
ALTER COLUMN "listingId" DROP NOT NULL,
ALTER COLUMN "night" DROP NOT NULL,
ALTER COLUMN "liveBeforeCents" DROP NOT NULL,
ALTER COLUMN "liveAfterCents" DROP NOT NULL;

-- AlterTable
ALTER TABLE "revenue_settings" ADD COLUMN     "marketMinSamples" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "marketWeightBps" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "marketWindowDays" INTEGER NOT NULL DEFAULT 3;

-- CreateTable
CREATE TABLE "market_observations" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "neighbourhood" TEXT NOT NULL,
    "bedrooms" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "occupied" BOOLEAN NOT NULL,
    "importId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "market_observations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "neighbourhood_pages" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "placeId" TEXT NOT NULL,
    "texts" JSONB NOT NULL DEFAULT '{}',
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "neighbourhood_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_codes" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "kind" "PromoKind" NOT NULL,
    "percentBps" INTEGER,
    "amountCents" INTEGER,
    "validFrom" DATE,
    "validUntil" DATE,
    "minNights" INTEGER NOT NULL DEFAULT 1,
    "maxUses" INTEGER,
    "oncePerGuest" BOOLEAN NOT NULL DEFAULT false,
    "allListings" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "promo_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_code_listings" (
    "promoCodeId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,

    CONSTRAINT "promo_code_listings_pkey" PRIMARY KEY ("promoCodeId","listingId")
);

-- CreateTable
CREATE TABLE "promo_redemptions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "promoCodeId" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "guestId" TEXT,
    "discountCents" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "market_observations_organizationId_neighbourhood_bedrooms_d_idx" ON "market_observations"("organizationId", "neighbourhood", "bedrooms", "date");

-- CreateIndex
CREATE UNIQUE INDEX "market_observations_organizationId_source_ref_date_key" ON "market_observations"("organizationId", "source", "ref", "date");

-- CreateIndex
CREATE UNIQUE INDEX "neighbourhood_pages_organizationId_placeId_key" ON "neighbourhood_pages"("organizationId", "placeId");

-- CreateIndex
CREATE UNIQUE INDEX "promo_codes_organizationId_code_key" ON "promo_codes"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "promo_codes_id_organizationId_key" ON "promo_codes"("id", "organizationId");

-- CreateIndex
CREATE INDEX "promo_code_listings_listingId_idx" ON "promo_code_listings"("listingId");

-- CreateIndex
CREATE UNIQUE INDEX "promo_redemptions_bookingId_key" ON "promo_redemptions"("bookingId");

-- CreateIndex
CREATE INDEX "promo_redemptions_promoCodeId_idx" ON "promo_redemptions"("promoCodeId");

-- CreateIndex
CREATE UNIQUE INDEX "promo_redemptions_bookingId_organizationId_key" ON "promo_redemptions"("bookingId", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "organizations_pricingToolTokenHash_key" ON "organizations"("pricingToolTokenHash");

-- CreateIndex
CREATE INDEX "revenue_price_changes_organizationId_ruleId_idx" ON "revenue_price_changes"("organizationId", "ruleId");

-- AddForeignKey
ALTER TABLE "market_observations" ADD CONSTRAINT "market_observations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neighbourhood_pages" ADD CONSTRAINT "neighbourhood_pages_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neighbourhood_pages" ADD CONSTRAINT "neighbourhood_pages_placeId_fkey" FOREIGN KEY ("placeId") REFERENCES "places"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_code_listings" ADD CONSTRAINT "promo_code_listings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_code_listings" ADD CONSTRAINT "promo_code_listings_promoCodeId_organizationId_fkey" FOREIGN KEY ("promoCodeId", "organizationId") REFERENCES "promo_codes"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_code_listings" ADD CONSTRAINT "promo_code_listings_listingId_organizationId_fkey" FOREIGN KEY ("listingId", "organizationId") REFERENCES "listings"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_promoCodeId_organizationId_fkey" FOREIGN KEY ("promoCodeId", "organizationId") REFERENCES "promo_codes"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_bookingId_organizationId_fkey" FOREIGN KEY ("bookingId", "organizationId") REFERENCES "bookings"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;



-- Row-level security (as in 20261128090000_deploy_health_rls).
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'sigma_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "market_observations", "neighbourhood_pages", "promo_codes", "promo_code_listings", "promo_redemptions" TO sigma_app';
  END IF;
END $$;

ALTER TABLE "market_observations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "market_observations"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "neighbourhood_pages" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "neighbourhood_pages"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "promo_codes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "promo_codes"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "promo_code_listings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "promo_code_listings"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "promo_redemptions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "promo_redemptions"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());
