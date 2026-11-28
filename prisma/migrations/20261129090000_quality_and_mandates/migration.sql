-- Lot 11, quality and trust: mandates (two types, termination by the owner, « au nom du propriétaire »), owner
-- settings (approval threshold, residency, bank account), expense approval, document vault fields, inspections with
-- reference photos, stocks, preventive maintenance, daily quality scores. RLS policies as in 20261128090000.

-- CreateEnum
CREATE TYPE "ExpenseApproval" AS ENUM ('NOT_REQUIRED', 'PENDING', 'APPROVED', 'REFUSED');

-- CreateEnum
CREATE TYPE "MandateType" AS ENUM ('FULL_MANAGEMENT', 'REMOTE_MANAGEMENT');

-- CreateEnum
CREATE TYPE "MandateStatus" AS ENUM ('ACTIVE', 'TERMINATION_REQUESTED', 'TERMINATED');

-- CreateEnum
CREATE TYPE "OwnerResidency" AS ENUM ('RESIDENT', 'NON_RESIDENT');

-- CreateEnum
CREATE TYPE "InspectionKind" AS ENUM ('ROUTINE', 'SPOT_CHECK');

-- CreateEnum
CREATE TYPE "InspectionStatus" AS ENUM ('IN_PROGRESS', 'DONE');

-- CreateEnum
CREATE TYPE "StockCategory" AS ENUM ('LINEN', 'AMENITIES', 'CLEANING', 'KITCHEN', 'OTHER');

-- CreateEnum
CREATE TYPE "EquipmentKind" AS ENUM ('AIR_CONDITIONING', 'WATER_HEATER', 'POOL', 'BOILER', 'GARDEN', 'APPLIANCE', 'OTHER');

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN     "approvalDecidedAt" TIMESTAMP(3),
ADD COLUMN     "approvalDecidedById" TEXT,
ADD COLUMN     "approvalNote" TEXT,
ADD COLUMN     "approvalRequestedAt" TIMESTAMP(3),
ADD COLUMN     "approvalStatus" "ExpenseApproval" NOT NULL DEFAULT 'NOT_REQUIRED';

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "mandateNoticeDays" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "qualityAlertBelow" INTEGER NOT NULL DEFAULT 70,
ADD COLUMN     "qualityDropPoints" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "remoteCommissionBps" INTEGER NOT NULL DEFAULT 1500;

-- AlterTable
ALTER TABLE "owner_documents" ADD COLUMN     "addedByOwner" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "validUntil" DATE;

-- CreateTable
CREATE TABLE "management_mandates" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "type" "MandateType" NOT NULL DEFAULT 'FULL_MANAGEMENT',
    "ownerNameListing" BOOLEAN NOT NULL DEFAULT false,
    "noticeDays" INTEGER NOT NULL DEFAULT 30,
    "startsOn" DATE NOT NULL,
    "status" "MandateStatus" NOT NULL DEFAULT 'ACTIVE',
    "terminationRequestedAt" TIMESTAMP(3),
    "terminationRequestedById" TEXT,
    "terminationEffectiveOn" DATE,
    "terminationReason" TEXT,
    "ownerKeepsListing" BOOLEAN,
    "terminatedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "management_mandates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "owner_settings" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "expenseApprovalThresholdCents" INTEGER,
    "residency" "OwnerResidency" NOT NULL DEFAULT 'RESIDENT',
    "residenceCountry" TEXT NOT NULL DEFAULT '',
    "accountHolder" TEXT NOT NULL DEFAULT '',
    "bankName" TEXT NOT NULL DEFAULT '',
    "bankAccountEnc" TEXT,
    "bankAccountLast4" TEXT,
    "swiftBic" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "owner_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_rooms" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "instructions" TEXT NOT NULL DEFAULT '',
    "referenceKey" TEXT,
    "referenceUpdatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inspection_rooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspections" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "kind" "InspectionKind" NOT NULL DEFAULT 'ROUTINE',
    "status" "InspectionStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "inspectorId" TEXT,
    "taskId" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "score" INTEGER,
    "createdById" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "inspections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_checks" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "inspectionId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "photoKey" TEXT,
    "conforms" BOOLEAN,
    "note" TEXT NOT NULL DEFAULT '',
    "checkedAt" TIMESTAMP(3),
    "checkedById" TEXT,

    CONSTRAINT "inspection_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_items" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "StockCategory" NOT NULL DEFAULT 'OTHER',
    "unit" TEXT NOT NULL DEFAULT 'unité',
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "minQuantity" INTEGER NOT NULL DEFAULT 0,
    "restockTaskId" TEXT,
    "countedAt" TIMESTAMP(3),
    "countedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_plans" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "equipment" "EquipmentKind" NOT NULL,
    "label" TEXT NOT NULL,
    "intervalDays" INTEGER NOT NULL,
    "leadDays" INTEGER NOT NULL DEFAULT 7,
    "nextDueOn" DATE NOT NULL,
    "lastDoneOn" DATE,
    "openTaskId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "maintenance_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quality_scores" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "computedOn" DATE NOT NULL,
    "score" INTEGER NOT NULL,
    "components" JSONB NOT NULL DEFAULT '{}',
    "alerted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quality_scores_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "management_mandates_organizationId_status_idx" ON "management_mandates"("organizationId", "status");

-- CreateIndex
CREATE INDEX "management_mandates_listingId_idx" ON "management_mandates"("listingId");

-- CreateIndex
CREATE INDEX "management_mandates_ownerId_idx" ON "management_mandates"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "owner_settings_ownerId_key" ON "owner_settings"("ownerId");

-- CreateIndex
CREATE INDEX "owner_settings_organizationId_idx" ON "owner_settings"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "owner_settings_ownerId_organizationId_key" ON "owner_settings"("ownerId", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_rooms_referenceKey_key" ON "inspection_rooms"("referenceKey");

-- CreateIndex
CREATE INDEX "inspection_rooms_listingId_position_idx" ON "inspection_rooms"("listingId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_rooms_id_organizationId_key" ON "inspection_rooms"("id", "organizationId");

-- CreateIndex
CREATE INDEX "inspections_organizationId_status_idx" ON "inspections"("organizationId", "status");

-- CreateIndex
CREATE INDEX "inspections_listingId_startedAt_idx" ON "inspections"("listingId", "startedAt");

-- CreateIndex
CREATE INDEX "inspections_inspectorId_idx" ON "inspections"("inspectorId");

-- CreateIndex
CREATE UNIQUE INDEX "inspections_id_organizationId_key" ON "inspections"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_checks_photoKey_key" ON "inspection_checks"("photoKey");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_checks_inspectionId_roomId_key" ON "inspection_checks"("inspectionId", "roomId");

-- CreateIndex
CREATE INDEX "stock_items_organizationId_idx" ON "stock_items"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_items_listingId_name_key" ON "stock_items"("listingId", "name");

-- CreateIndex
CREATE INDEX "maintenance_plans_organizationId_active_nextDueOn_idx" ON "maintenance_plans"("organizationId", "active", "nextDueOn");

-- CreateIndex
CREATE INDEX "maintenance_plans_listingId_idx" ON "maintenance_plans"("listingId");

-- CreateIndex
CREATE INDEX "quality_scores_organizationId_computedOn_idx" ON "quality_scores"("organizationId", "computedOn");

-- CreateIndex
CREATE UNIQUE INDEX "quality_scores_listingId_computedOn_key" ON "quality_scores"("listingId", "computedOn");

-- AddForeignKey
ALTER TABLE "management_mandates" ADD CONSTRAINT "management_mandates_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "management_mandates" ADD CONSTRAINT "management_mandates_listingId_organizationId_fkey" FOREIGN KEY ("listingId", "organizationId") REFERENCES "listings"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "management_mandates" ADD CONSTRAINT "management_mandates_ownerId_organizationId_fkey" FOREIGN KEY ("ownerId", "organizationId") REFERENCES "users"("id", "organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "owner_settings" ADD CONSTRAINT "owner_settings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_settings" ADD CONSTRAINT "owner_settings_ownerId_organizationId_fkey" FOREIGN KEY ("ownerId", "organizationId") REFERENCES "users"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "inspection_rooms" ADD CONSTRAINT "inspection_rooms_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_rooms" ADD CONSTRAINT "inspection_rooms_listingId_organizationId_fkey" FOREIGN KEY ("listingId", "organizationId") REFERENCES "listings"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_listingId_organizationId_fkey" FOREIGN KEY ("listingId", "organizationId") REFERENCES "listings"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_inspectorId_fkey" FOREIGN KEY ("inspectorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_checks" ADD CONSTRAINT "inspection_checks_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_checks" ADD CONSTRAINT "inspection_checks_inspectionId_organizationId_fkey" FOREIGN KEY ("inspectionId", "organizationId") REFERENCES "inspections"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_checks" ADD CONSTRAINT "inspection_checks_roomId_organizationId_fkey" FOREIGN KEY ("roomId", "organizationId") REFERENCES "inspection_rooms"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_listingId_organizationId_fkey" FOREIGN KEY ("listingId", "organizationId") REFERENCES "listings"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_plans" ADD CONSTRAINT "maintenance_plans_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_plans" ADD CONSTRAINT "maintenance_plans_listingId_organizationId_fkey" FOREIGN KEY ("listingId", "organizationId") REFERENCES "listings"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_scores" ADD CONSTRAINT "quality_scores_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_scores" ADD CONSTRAINT "quality_scores_listingId_organizationId_fkey" FOREIGN KEY ("listingId", "organizationId") REFERENCES "listings"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;


-- At most one mandate not terminated per home.
CREATE UNIQUE INDEX "management_mandates_open_key" ON "management_mandates"("listingId") WHERE "status" <> 'TERMINATED';

ALTER TABLE "management_mandates" ADD CONSTRAINT "management_mandates_check" CHECK (
  "noticeDays" BETWEEN 0 AND 180
  AND (("status" = 'ACTIVE') = ("terminationRequestedAt" IS NULL))
  AND (("terminationRequestedAt" IS NULL) = ("terminationEffectiveOn" IS NULL))
  AND (("status" = 'TERMINATED') = ("terminatedAt" IS NOT NULL))
  AND char_length(coalesce("terminationReason", '')) <= 1000
);

ALTER TABLE "organizations" ADD CONSTRAINT "organizations_quality_mandates_check" CHECK (
  "remoteCommissionBps" BETWEEN 0 AND 10000
  AND "mandateNoticeDays" BETWEEN 0 AND 180
  AND "qualityAlertBelow" BETWEEN 0 AND 100
  AND "qualityDropPoints" BETWEEN 1 AND 100
);

ALTER TABLE "owner_settings" ADD CONSTRAINT "owner_settings_check" CHECK (
  ("expenseApprovalThresholdCents" IS NULL OR "expenseApprovalThresholdCents" >= 0)
  AND "residenceCountry" ~ '^([A-Z]{2})?$'
  AND char_length("accountHolder") <= 160
  AND char_length("bankName") <= 160
  AND "swiftBic" ~ '^([A-Z0-9]{8}|[A-Z0-9]{11})?$'
  AND (("bankAccountEnc" IS NULL) = ("bankAccountLast4" IS NULL))
);

ALTER TABLE "expenses" ADD CONSTRAINT "expenses_approval_check" CHECK (
  ("approvalStatus" = 'NOT_REQUIRED' OR "approvalRequestedAt" IS NOT NULL)
  AND (("approvalStatus" IN ('APPROVED', 'REFUSED')) = ("approvalDecidedAt" IS NOT NULL))
  AND ("status" = 'DRAFT' OR "approvalStatus" IN ('NOT_REQUIRED', 'APPROVED'))
  AND char_length(coalesce("approvalNote", '')) <= 500
);

ALTER TABLE "inspections" ADD CONSTRAINT "inspections_check" CHECK (
  (("status" = 'DONE') = ("completedAt" IS NOT NULL))
  AND ("score" IS NULL OR "score" BETWEEN 0 AND 100)
  AND char_length("notes") <= 2000
);

ALTER TABLE "inspection_rooms" ADD CONSTRAINT "inspection_rooms_check" CHECK (
  char_length("name") BETWEEN 1 AND 80 AND char_length("instructions") <= 500 AND "position" >= 0
);

ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_check" CHECK (
  char_length("name") BETWEEN 1 AND 80 AND char_length("unit") BETWEEN 1 AND 30
  AND "quantity" BETWEEN 0 AND 100000 AND "minQuantity" BETWEEN 0 AND 100000
);

ALTER TABLE "maintenance_plans" ADD CONSTRAINT "maintenance_plans_check" CHECK (
  char_length("label") BETWEEN 2 AND 120 AND "intervalDays" BETWEEN 1 AND 3660 AND "leadDays" BETWEEN 0 AND 90
);

ALTER TABLE "quality_scores" ADD CONSTRAINT "quality_scores_check" CHECK ("score" BETWEEN 0 AND 100);

-- Row-level security (as in 20261128090000_deploy_health_rls).
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'sigma_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "management_mandates", "owner_settings", "inspection_rooms", "inspections", "inspection_checks", "stock_items", "maintenance_plans", "quality_scores" TO sigma_app';
  END IF;
END $$;

ALTER TABLE "management_mandates" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "management_mandates"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "owner_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "owner_settings"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "inspection_rooms" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "inspection_rooms"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "inspections" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "inspections"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "inspection_checks" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "inspection_checks"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "stock_items" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "stock_items"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "maintenance_plans" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "maintenance_plans"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "quality_scores" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "quality_scores"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());
