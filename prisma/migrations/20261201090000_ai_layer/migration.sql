-- Lot 13 : intelligence artificielle (réglages, journal d'usage et coûts, brouillons d'annonces, résumé quotidien).
-- CreateEnum
CREATE TYPE "AiKind" AS ENUM ('LISTING_TEXT', 'MESSAGE_TRANSLATION', 'REVIEW_REPLY', 'DAILY_SUMMARY', 'MESSAGE_TO_TASK');

-- CreateEnum
CREATE TYPE "AiUsageStatus" AS ENUM ('PENDING', 'OK', 'ERROR', 'REFUSED');

-- CreateEnum
CREATE TYPE "AiDraftStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED');

-- CreateTable
CREATE TABLE "ai_settings" (
    "organizationId" TEXT NOT NULL,
    "listingText" BOOLEAN NOT NULL DEFAULT false,
    "messageTranslation" BOOLEAN NOT NULL DEFAULT false,
    "reviewReply" BOOLEAN NOT NULL DEFAULT false,
    "dailySummary" BOOLEAN NOT NULL DEFAULT false,
    "dailySummaryEmail" BOOLEAN NOT NULL DEFAULT false,
    "messageToTask" BOOLEAN NOT NULL DEFAULT false,
    "monthlyRequestQuota" INTEGER NOT NULL DEFAULT 300,
    "monthlyTokenQuota" INTEGER NOT NULL DEFAULT 600000,
    "model" TEXT,
    "noticeAcceptedAt" TIMESTAMP(3),
    "noticeAcceptedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_settings_pkey" PRIMARY KEY ("organizationId")
);

-- CreateTable
CREATE TABLE "ai_usage" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" "AiKind" NOT NULL,
    "status" "AiUsageStatus" NOT NULL DEFAULT 'PENDING',
    "actorId" TEXT,
    "targetType" TEXT,
    "targetId" TEXT,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "promptTokens" INTEGER NOT NULL DEFAULT 0,
    "cachedTokens" INTEGER NOT NULL DEFAULT 0,
    "completionTokens" INTEGER NOT NULL DEFAULT 0,
    "costMicroUsd" INTEGER NOT NULL DEFAULT 0,
    "redactions" INTEGER NOT NULL DEFAULT 0,
    "durationMs" INTEGER,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_listing_drafts" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" "AiDraftStatus" NOT NULL DEFAULT 'PENDING',
    "usageId" TEXT,
    "createdById" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_listing_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_daily_summaries" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "text" TEXT NOT NULL,
    "facts" JSONB NOT NULL,
    "usageId" TEXT,
    "emailedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_daily_summaries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_usage_organizationId_createdAt_idx" ON "ai_usage"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "ai_listing_drafts_organizationId_listingId_createdAt_idx" ON "ai_listing_drafts"("organizationId", "listingId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ai_daily_summaries_organizationId_day_key" ON "ai_daily_summaries"("organizationId", "day");

-- AddForeignKey
ALTER TABLE "ai_settings" ADD CONSTRAINT "ai_settings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_listing_drafts" ADD CONSTRAINT "ai_listing_drafts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_listing_drafts" ADD CONSTRAINT "ai_listing_drafts_listingId_organizationId_fkey" FOREIGN KEY ("listingId", "organizationId") REFERENCES "listings"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ai_daily_summaries" ADD CONSTRAINT "ai_daily_summaries_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Quotas are counts (0 = nothing allowed); the model is one the code knows (lib/ai/models.ts), checked there.
ALTER TABLE "ai_settings" ADD CONSTRAINT "ai_settings_quota_check" CHECK ("monthlyRequestQuota" >= 0 AND "monthlyRequestQuota" <= 1000000 AND "monthlyTokenQuota" >= 0 AND "monthlyTokenQuota" <= 1000000000);
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_counts_check" CHECK ("promptTokens" >= 0 AND "cachedTokens" >= 0 AND "completionTokens" >= 0 AND "costMicroUsd" >= 0 AND "redactions" >= 0);
ALTER TABLE "ai_listing_drafts" ADD CONSTRAINT "ai_listing_drafts_locale_check" CHECK ("locale" IN ('fr', 'en', 'es', 'ar', 'zh', 'ko', 'ja'));

-- Row-level security (as in 20261128090000_deploy_health_rls).
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'sigma_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "ai_settings", "ai_usage", "ai_listing_drafts", "ai_daily_summaries" TO sigma_app';
  END IF;
END $$;

ALTER TABLE "ai_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "ai_settings"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "ai_usage" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "ai_usage"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "ai_listing_drafts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "ai_listing_drafts"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "ai_daily_summaries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "ai_daily_summaries"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());
