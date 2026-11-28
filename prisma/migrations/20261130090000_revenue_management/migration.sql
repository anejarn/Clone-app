-- Lot 12 : gestion des revenus (prix plancher / plafond, événements, suggestions, mode automatique, journal).

-- CreateEnum
CREATE TYPE "RevenueOccupancyScope" AS ENUM ('HOME', 'ORGANIZATION');

-- CreateEnum
CREATE TYPE "RevenueMode" AS ENUM ('SUGGEST', 'AUTO');

-- CreateEnum
CREATE TYPE "RevenueEventCategory" AS ENUM ('SCHOOL_HOLIDAY', 'RELIGIOUS', 'NATIONAL', 'FESTIVAL', 'SPORT', 'OTHER');

-- CreateEnum
CREATE TYPE "RevenueSuggestionStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'APPLIED');

-- CreateEnum
CREATE TYPE "RevenueChangeOrigin" AS ENUM ('ACCEPTED', 'AUTO', 'UNDO');

-- CreateTable
CREATE TABLE "revenue_settings" (
    "organizationId" TEXT NOT NULL,
    "horizonDays" INTEGER NOT NULL DEFAULT 180,
    "occupancyScope" "RevenueOccupancyScope" NOT NULL DEFAULT 'HOME',
    "occupancyWindowDays" INTEGER NOT NULL DEFAULT 14,
    "occupancyHorizonDays" INTEGER NOT NULL DEFAULT 60,
    "highOccupancyBps" INTEGER NOT NULL DEFAULT 8000,
    "highOccupancyAdjBps" INTEGER NOT NULL DEFAULT 1000,
    "lowOccupancyBps" INTEGER NOT NULL DEFAULT 4000,
    "lowOccupancyAdjBps" INTEGER NOT NULL DEFAULT -1000,
    "lastMinuteDays" INTEGER NOT NULL DEFAULT 7,
    "lastMinuteAdjBps" INTEGER NOT NULL DEFAULT -1500,
    "farFutureDays" INTEGER NOT NULL DEFAULT 120,
    "farFutureAdjBps" INTEGER NOT NULL DEFAULT 1000,
    "gapMaxNights" INTEGER NOT NULL DEFAULT 2,
    "gapAdjBps" INTEGER NOT NULL DEFAULT -1500,
    "gapMinStay" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "revenue_settings_pkey" PRIMARY KEY ("organizationId")
);

-- CreateTable
CREATE TABLE "revenue_listings" (
    "listingId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "floorCents" INTEGER NOT NULL,
    "ceilingCents" INTEGER NOT NULL,
    "mode" "RevenueMode" NOT NULL DEFAULT 'SUGGEST',
    "maxDailyChangeBps" INTEGER NOT NULL DEFAULT 1000,
    "lastAutoRunOn" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "revenue_listings_pkey" PRIMARY KEY ("listingId")
);

-- CreateTable
CREATE TABLE "revenue_events" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "RevenueEventCategory" NOT NULL DEFAULT 'OTHER',
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "adjustmentType" "PriceAdjustmentType" NOT NULL,
    "percentBps" INTEGER,
    "amountCents" INTEGER,
    "toVerify" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "revenue_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "revenue_suggestions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "night" DATE NOT NULL,
    "currentCents" INTEGER NOT NULL,
    "suggestedCents" INTEGER NOT NULL,
    "currentMinNights" INTEGER NOT NULL,
    "suggestedMinNights" INTEGER,
    "reasons" JSONB NOT NULL DEFAULT '[]',
    "status" "RevenueSuggestionStatus" NOT NULL DEFAULT 'PENDING',
    "computedOn" DATE NOT NULL,
    "appliedCents" INTEGER,
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "revenue_suggestions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "revenue_night_prices" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "night" DATE NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "minNights" INTEGER,
    "origin" "RevenueChangeOrigin" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "revenue_night_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "revenue_price_changes" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "night" DATE NOT NULL,
    "beforeCents" INTEGER,
    "beforeMinNights" INTEGER,
    "afterCents" INTEGER,
    "afterMinNights" INTEGER,
    "liveBeforeCents" INTEGER NOT NULL,
    "liveAfterCents" INTEGER NOT NULL,
    "origin" "RevenueChangeOrigin" NOT NULL,
    "suggestionId" TEXT,
    "batchId" TEXT NOT NULL,
    "actorId" TEXT,
    "undoneAt" TIMESTAMP(3),
    "undoneById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "revenue_price_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "revenue_listings_organizationId_idx" ON "revenue_listings"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "revenue_listings_listingId_organizationId_key" ON "revenue_listings"("listingId", "organizationId");

-- CreateIndex
CREATE INDEX "revenue_events_organizationId_endDate_idx" ON "revenue_events"("organizationId", "endDate");

-- CreateIndex
CREATE INDEX "revenue_suggestions_organizationId_status_idx" ON "revenue_suggestions"("organizationId", "status");

-- CreateIndex
CREATE INDEX "revenue_suggestions_listingId_status_night_idx" ON "revenue_suggestions"("listingId", "status", "night");

-- CreateIndex
CREATE INDEX "revenue_night_prices_organizationId_night_idx" ON "revenue_night_prices"("organizationId", "night");

-- CreateIndex
CREATE UNIQUE INDEX "revenue_night_prices_listingId_night_key" ON "revenue_night_prices"("listingId", "night");

-- CreateIndex
CREATE INDEX "revenue_price_changes_organizationId_createdAt_idx" ON "revenue_price_changes"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "revenue_price_changes_listingId_createdAt_idx" ON "revenue_price_changes"("listingId", "createdAt");

-- CreateIndex
CREATE INDEX "revenue_price_changes_batchId_idx" ON "revenue_price_changes"("batchId");

-- AddForeignKey
ALTER TABLE "revenue_settings" ADD CONSTRAINT "revenue_settings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revenue_listings" ADD CONSTRAINT "revenue_listings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revenue_listings" ADD CONSTRAINT "revenue_listings_listingId_organizationId_fkey" FOREIGN KEY ("listingId", "organizationId") REFERENCES "listings"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revenue_events" ADD CONSTRAINT "revenue_events_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revenue_suggestions" ADD CONSTRAINT "revenue_suggestions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revenue_suggestions" ADD CONSTRAINT "revenue_suggestions_listingId_organizationId_fkey" FOREIGN KEY ("listingId", "organizationId") REFERENCES "listings"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revenue_night_prices" ADD CONSTRAINT "revenue_night_prices_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revenue_night_prices" ADD CONSTRAINT "revenue_night_prices_listingId_organizationId_fkey" FOREIGN KEY ("listingId", "organizationId") REFERENCES "listings"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revenue_price_changes" ADD CONSTRAINT "revenue_price_changes_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revenue_price_changes" ADD CONSTRAINT "revenue_price_changes_listingId_organizationId_fkey" FOREIGN KEY ("listingId", "organizationId") REFERENCES "listings"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;


-- Checks (lib/revenue/rules.ts: boundsError, PARAM_BOUNDS, DAILY_CAP_BPS_*).
ALTER TABLE "revenue_listings" ADD CONSTRAINT "revenue_listings_bounds_check" CHECK (
  "floorCents" >= 100 AND "floorCents" <= "ceilingCents" AND "ceilingCents" <= 100000000 AND "maxDailyChangeBps" BETWEEN 100 AND 10000
);

ALTER TABLE "revenue_settings" ADD CONSTRAINT "revenue_settings_check" CHECK (
  "horizonDays" BETWEEN 7 AND 365 AND "occupancyWindowDays" BETWEEN 3 AND 60 AND "occupancyHorizonDays" BETWEEN 0 AND 365
  AND "highOccupancyBps" BETWEEN 0 AND 10000 AND "lowOccupancyBps" BETWEEN 0 AND 10000 AND "lowOccupancyBps" < "highOccupancyBps"
  AND "lastMinuteDays" BETWEEN 0 AND 60 AND "farFutureDays" BETWEEN 0 AND 730 AND "gapMaxNights" BETWEEN 0 AND 7
  AND "highOccupancyAdjBps" BETWEEN -9000 AND 50000 AND "lowOccupancyAdjBps" BETWEEN -9000 AND 50000
  AND "lastMinuteAdjBps" BETWEEN -9000 AND 50000 AND "farFutureAdjBps" BETWEEN -9000 AND 50000 AND "gapAdjBps" BETWEEN -9000 AND 50000
);

ALTER TABLE "revenue_events" ADD CONSTRAINT "revenue_events_check" CHECK (
  char_length("name") BETWEEN 2 AND 120 AND "startDate" <= "endDate" AND "endDate" - "startDate" <= 366
  AND (("adjustmentType" = 'PERCENT' AND "percentBps" BETWEEN -9000 AND 50000 AND "amountCents" IS NULL)
    OR ("adjustmentType" = 'FIXED' AND "amountCents" BETWEEN -100000000 AND 100000000 AND "percentBps" IS NULL))
);

ALTER TABLE "revenue_suggestions" ADD CONSTRAINT "revenue_suggestions_check" CHECK (
  "currentCents" >= 0 AND "suggestedCents" >= 100 AND "currentMinNights" >= 1 AND ("suggestedMinNights" IS NULL OR "suggestedMinNights" >= 1)
);

ALTER TABLE "revenue_night_prices" ADD CONSTRAINT "revenue_night_prices_check" CHECK (
  "priceCents" >= 100 AND ("minNights" IS NULL OR "minNights" >= 1) AND "origin" <> 'UNDO'
);

-- One suggestion to validate per home and night.
CREATE UNIQUE INDEX "revenue_suggestions_pending_key" ON "revenue_suggestions"("listingId", "night") WHERE "status" = 'PENDING';

-- Row-level security (as in 20261128090000_deploy_health_rls).
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'sigma_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "revenue_settings", "revenue_listings", "revenue_events", "revenue_suggestions", "revenue_night_prices", "revenue_price_changes" TO sigma_app';
  END IF;
END $$;

ALTER TABLE "revenue_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "revenue_settings"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "revenue_listings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "revenue_listings"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "revenue_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "revenue_events"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "revenue_suggestions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "revenue_suggestions"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "revenue_night_prices" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "revenue_night_prices"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "revenue_price_changes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "revenue_price_changes"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());
