-- ---------- V2-5: syndic de copropriété (loi 18-00 modifiée par 106-12 et 30-24) ----------
-- Copropriétés managed by an organization as syndic: buildings, lots, copropriétaires (role COOWNER for their accounts,
-- conseil syndical flag), keys of tantièmes, annual budgets, calls (appels de charges) and their items per lot and
-- owner, payments recorded by hand, reminders, supplier invoices, common-area tickets, assemblies with their
-- resolutions and electronic votes, files. The copropriété's accounts live in these tables only: never in Sigma's own
-- finances (financial_entries, owner statements, dashboards).
-- Every table carries organizationId and is confined to it by row-level security (policies at the end, as in
-- 20261128090000_deploy_health_rls); composite foreign keys keep each row in its copropriété's organization.
-- The rules that name COOWNER are in 20261207090100_syndic_rules (a value added by ALTER TYPE … ADD VALUE can only be
-- used once committed).

-- CreateEnum
CREATE TYPE "CoproLotType" AS ENUM ('APARTMENT', 'COMMERCIAL', 'OFFICE', 'PARKING', 'STORAGE', 'VILLA', 'OTHER');

-- CreateEnum
CREATE TYPE "CoproKeyKind" AS ENUM ('GENERAL', 'SPECIAL');

-- CreateEnum
CREATE TYPE "CoproExpenseCategory" AS ENUM ('MAINTENANCE', 'CLEANING', 'ELECTRICITY', 'WATER', 'ELEVATOR', 'POOL', 'GARDEN', 'SECURITY', 'INSURANCE', 'MANAGEMENT_FEES', 'WORKS', 'OTHER');

-- CreateEnum
CREATE TYPE "CoproBudgetStatus" AS ENUM ('DRAFT', 'ADOPTED', 'CLOSED');

-- CreateEnum
CREATE TYPE "CoproCallKind" AS ENUM ('PROVISIONAL', 'REGULARISATION', 'EXCEPTIONAL');

-- CreateEnum
CREATE TYPE "CoproPaymentMethod" AS ENUM ('TRANSFER', 'CHEQUE', 'CASH');

-- CreateEnum
CREATE TYPE "CoproTicketArea" AS ENUM ('ELEVATOR', 'POOL', 'GARDEN', 'LIGHTING', 'CLEANING', 'PLUMBING', 'SECURITY', 'OTHER');

-- CreateEnum
CREATE TYPE "CoproTicketStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'WAITING', 'RESOLVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CoproTicketEventKind" AS ENUM ('CREATED', 'COMMENT', 'STATUS', 'ASSIGNED', 'PHOTO');

-- CreateEnum
CREATE TYPE "CoproAssemblyKind" AS ENUM ('ORDINARY', 'EXTRAORDINARY');

-- CreateEnum
CREATE TYPE "CoproAssemblyStatus" AS ENUM ('DRAFT', 'CONVENED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CoproMajority" AS ENUM ('SIMPLE', 'ABSOLUTE', 'QUALIFIED', 'DOUBLE', 'UNANIMITY');

-- CreateEnum
CREATE TYPE "CoproVoteChoice" AS ENUM ('FOR', 'AGAINST', 'ABSTAIN');

-- CreateEnum
CREATE TYPE "CoproFileKind" AS ENUM ('INVOICE', 'TICKET_PHOTO', 'ASSEMBLY_DOCUMENT');

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'COOWNER';

-- AlterTable
ALTER TABLE "invitations" ADD COLUMN     "coproOwnerId" TEXT;

-- CreateTable
CREATE TABLE "coproprietes" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL DEFAULT '',
    "city" TEXT NOT NULL DEFAULT '',
    "callsPerYear" INTEGER NOT NULL DEFAULT 4,
    "worksFundBps" INTEGER NOT NULL DEFAULT 500,
    "paymentDueDays" INTEGER NOT NULL DEFAULT 30,
    "reminderDelaysDays" INTEGER[] DEFAULT ARRAY[15, 45, 90]::INTEGER[],
    "autoReminders" BOOLEAN NOT NULL DEFAULT false,
    "quorumBps" INTEGER NOT NULL DEFAULT 5000,
    "noticeDays" INTEGER NOT NULL DEFAULT 15,
    "absoluteThresholdBps" INTEGER NOT NULL DEFAULT 5000,
    "qualifiedThresholdBps" INTEGER NOT NULL DEFAULT 6667,
    "doubleThresholdBps" INTEGER NOT NULL DEFAULT 6667,
    "doubleHeadcountBps" INTEGER NOT NULL DEFAULT 5000,
    "debtorNamesToCouncil" BOOLEAN NOT NULL DEFAULT true,
    "debtorNamesToAll" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coproprietes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_buildings" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "coproprieteId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "copro_buildings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_lots" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "coproprieteId" TEXT NOT NULL,
    "buildingId" TEXT,
    "number" TEXT NOT NULL,
    "type" "CoproLotType" NOT NULL DEFAULT 'APARTMENT',
    "floor" INTEGER,
    "surfaceM2" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "copro_lots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_owners" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "coproprieteId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "userId" TEXT,
    "council" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "copro_owners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_ownerships" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "lotId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "shareBps" INTEGER NOT NULL DEFAULT 10000,

    CONSTRAINT "copro_ownerships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_keys" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "coproprieteId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "CoproKeyKind" NOT NULL DEFAULT 'SPECIAL',
    "buildingId" TEXT,
    "totalTantiemes" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "copro_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_tantiemes" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "lotId" TEXT NOT NULL,
    "tantiemes" INTEGER NOT NULL,

    CONSTRAINT "copro_tantiemes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_budgets" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "coproprieteId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "status" "CoproBudgetStatus" NOT NULL DEFAULT 'DRAFT',
    "worksFundBps" INTEGER NOT NULL,
    "adoptedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "copro_budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_budget_lines" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "budgetId" TEXT NOT NULL,
    "category" "CoproExpenseCategory" NOT NULL,
    "label" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "copro_budget_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_calls" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "coproprieteId" TEXT NOT NULL,
    "budgetId" TEXT,
    "kind" "CoproCallKind" NOT NULL,
    "label" TEXT NOT NULL,
    "periodIndex" INTEGER,
    "issueDate" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "budgetCents" INTEGER NOT NULL DEFAULT 0,
    "worksFundCents" INTEGER NOT NULL DEFAULT 0,
    "issuedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "copro_calls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_call_items" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "callId" TEXT NOT NULL,
    "lotId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "budgetCents" INTEGER NOT NULL DEFAULT 0,
    "worksFundCents" INTEGER NOT NULL DEFAULT 0,
    "detail" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "copro_call_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_payments" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "coproprieteId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "method" "CoproPaymentMethod" NOT NULL,
    "receivedOn" DATE NOT NULL,
    "reference" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "recordedById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "copro_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_reminders" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "coproprieteId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "amountDueCents" INTEGER NOT NULL,
    "oldestDueDate" DATE NOT NULL,
    "delivered" BOOLEAN NOT NULL DEFAULT false,
    "sentById" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "copro_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_invoices" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "coproprieteId" TEXT NOT NULL,
    "budgetLineId" TEXT,
    "category" "CoproExpenseCategory" NOT NULL,
    "supplier" TEXT NOT NULL,
    "number" TEXT NOT NULL DEFAULT '',
    "invoiceDate" DATE NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "paidOn" DATE,
    "paidMethod" "CoproPaymentMethod",
    "fileId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "copro_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_tickets" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "coproprieteId" TEXT NOT NULL,
    "buildingId" TEXT,
    "area" "CoproTicketArea" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "status" "CoproTicketStatus" NOT NULL DEFAULT 'OPEN',
    "reporterId" TEXT,
    "assigneeId" TEXT,
    "supplier" TEXT NOT NULL DEFAULT '',
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "copro_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_ticket_events" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "authorId" TEXT,
    "kind" "CoproTicketEventKind" NOT NULL,
    "body" TEXT,
    "details" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "copro_ticket_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_assemblies" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "coproprieteId" TEXT NOT NULL,
    "kind" "CoproAssemblyKind" NOT NULL DEFAULT 'ORDINARY',
    "title" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "place" TEXT NOT NULL DEFAULT '',
    "visioUrl" TEXT,
    "status" "CoproAssemblyStatus" NOT NULL DEFAULT 'DRAFT',
    "quorumBps" INTEGER NOT NULL,
    "voteOpensAt" TIMESTAMP(3),
    "voteClosesAt" TIMESTAMP(3),
    "convenedAt" TIMESTAMP(3),
    "convenedById" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "copro_assemblies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_resolutions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assemblyId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "keyId" TEXT NOT NULL,
    "majority" "CoproMajority" NOT NULL DEFAULT 'SIMPLE',
    "thresholdBps" INTEGER,
    "headcountBps" INTEGER,
    "result" JSONB,
    "adopted" BOOLEAN,

    CONSTRAINT "copro_resolutions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_votes" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "coproprieteId" TEXT NOT NULL,
    "resolutionId" TEXT NOT NULL,
    "lotId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "voterId" TEXT NOT NULL,
    "choice" "CoproVoteChoice" NOT NULL,
    "weight" INTEGER NOT NULL,
    "castAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "copro_votes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copro_files" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "coproprieteId" TEXT NOT NULL,
    "kind" "CoproFileKind" NOT NULL,
    "title" TEXT NOT NULL,
    "fileKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "ticketId" TEXT,
    "assemblyId" TEXT,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "copro_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "coproprietes_organizationId_idx" ON "coproprietes"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "coproprietes_id_organizationId_key" ON "coproprietes"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "copro_buildings_id_coproprieteId_key" ON "copro_buildings"("id", "coproprieteId");

-- CreateIndex
CREATE UNIQUE INDEX "copro_buildings_coproprieteId_name_key" ON "copro_buildings"("coproprieteId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "copro_lots_id_coproprieteId_key" ON "copro_lots"("id", "coproprieteId");

-- CreateIndex
CREATE UNIQUE INDEX "copro_lots_coproprieteId_number_key" ON "copro_lots"("coproprieteId", "number");

-- CreateIndex
CREATE INDEX "copro_owners_userId_idx" ON "copro_owners"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "copro_owners_id_organizationId_key" ON "copro_owners"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "copro_owners_id_coproprieteId_key" ON "copro_owners"("id", "coproprieteId");

-- CreateIndex
CREATE UNIQUE INDEX "copro_owners_coproprieteId_userId_key" ON "copro_owners"("coproprieteId", "userId");

-- CreateIndex
CREATE INDEX "copro_ownerships_ownerId_idx" ON "copro_ownerships"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "copro_ownerships_lotId_ownerId_key" ON "copro_ownerships"("lotId", "ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "copro_keys_id_coproprieteId_key" ON "copro_keys"("id", "coproprieteId");

-- CreateIndex
CREATE UNIQUE INDEX "copro_keys_coproprieteId_name_key" ON "copro_keys"("coproprieteId", "name");

-- CreateIndex
CREATE INDEX "copro_tantiemes_lotId_idx" ON "copro_tantiemes"("lotId");

-- CreateIndex
CREATE UNIQUE INDEX "copro_tantiemes_keyId_lotId_key" ON "copro_tantiemes"("keyId", "lotId");

-- CreateIndex
CREATE UNIQUE INDEX "copro_budgets_coproprieteId_year_key" ON "copro_budgets"("coproprieteId", "year");

-- CreateIndex
CREATE INDEX "copro_budget_lines_budgetId_idx" ON "copro_budget_lines"("budgetId");

-- CreateIndex
CREATE INDEX "copro_calls_coproprieteId_issueDate_idx" ON "copro_calls"("coproprieteId", "issueDate");

-- CreateIndex
CREATE UNIQUE INDEX "copro_calls_budgetId_kind_periodIndex_key" ON "copro_calls"("budgetId", "kind", "periodIndex");

-- CreateIndex
CREATE INDEX "copro_call_items_ownerId_idx" ON "copro_call_items"("ownerId");

-- CreateIndex
CREATE INDEX "copro_call_items_lotId_idx" ON "copro_call_items"("lotId");

-- CreateIndex
CREATE UNIQUE INDEX "copro_call_items_callId_lotId_ownerId_key" ON "copro_call_items"("callId", "lotId", "ownerId");

-- CreateIndex
CREATE INDEX "copro_payments_coproprieteId_receivedOn_idx" ON "copro_payments"("coproprieteId", "receivedOn");

-- CreateIndex
CREATE INDEX "copro_payments_ownerId_idx" ON "copro_payments"("ownerId");

-- CreateIndex
CREATE INDEX "copro_reminders_coproprieteId_sentAt_idx" ON "copro_reminders"("coproprieteId", "sentAt");

-- CreateIndex
CREATE INDEX "copro_reminders_ownerId_oldestDueDate_idx" ON "copro_reminders"("ownerId", "oldestDueDate");

-- CreateIndex
CREATE UNIQUE INDEX "copro_invoices_fileId_key" ON "copro_invoices"("fileId");

-- CreateIndex
CREATE INDEX "copro_invoices_coproprieteId_invoiceDate_idx" ON "copro_invoices"("coproprieteId", "invoiceDate");

-- CreateIndex
CREATE INDEX "copro_tickets_coproprieteId_status_idx" ON "copro_tickets"("coproprieteId", "status");

-- CreateIndex
CREATE INDEX "copro_tickets_assigneeId_idx" ON "copro_tickets"("assigneeId");

-- CreateIndex
CREATE INDEX "copro_ticket_events_ticketId_createdAt_idx" ON "copro_ticket_events"("ticketId", "createdAt");

-- CreateIndex
CREATE INDEX "copro_assemblies_coproprieteId_scheduledAt_idx" ON "copro_assemblies"("coproprieteId", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "copro_resolutions_assemblyId_position_key" ON "copro_resolutions"("assemblyId", "position");

-- CreateIndex
CREATE INDEX "copro_votes_ownerId_idx" ON "copro_votes"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "copro_votes_resolutionId_lotId_key" ON "copro_votes"("resolutionId", "lotId");

-- CreateIndex
CREATE UNIQUE INDEX "copro_files_fileKey_key" ON "copro_files"("fileKey");

-- CreateIndex
CREATE INDEX "copro_files_coproprieteId_idx" ON "copro_files"("coproprieteId");

-- CreateIndex
CREATE INDEX "invitations_coproOwnerId_idx" ON "invitations"("coproOwnerId");

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_coproOwnerId_organizationId_fkey" FOREIGN KEY ("coproOwnerId", "organizationId") REFERENCES "copro_owners"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "coproprietes" ADD CONSTRAINT "coproprietes_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_buildings" ADD CONSTRAINT "copro_buildings_coproprieteId_organizationId_fkey" FOREIGN KEY ("coproprieteId", "organizationId") REFERENCES "coproprietes"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "copro_lots" ADD CONSTRAINT "copro_lots_coproprieteId_organizationId_fkey" FOREIGN KEY ("coproprieteId", "organizationId") REFERENCES "coproprietes"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "copro_lots" ADD CONSTRAINT "copro_lots_buildingId_coproprieteId_fkey" FOREIGN KEY ("buildingId", "coproprieteId") REFERENCES "copro_buildings"("id", "coproprieteId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "copro_owners" ADD CONSTRAINT "copro_owners_coproprieteId_organizationId_fkey" FOREIGN KEY ("coproprieteId", "organizationId") REFERENCES "coproprietes"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "copro_owners" ADD CONSTRAINT "copro_owners_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_ownerships" ADD CONSTRAINT "copro_ownerships_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "copro_lots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_ownerships" ADD CONSTRAINT "copro_ownerships_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "copro_owners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_keys" ADD CONSTRAINT "copro_keys_coproprieteId_organizationId_fkey" FOREIGN KEY ("coproprieteId", "organizationId") REFERENCES "coproprietes"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "copro_keys" ADD CONSTRAINT "copro_keys_buildingId_coproprieteId_fkey" FOREIGN KEY ("buildingId", "coproprieteId") REFERENCES "copro_buildings"("id", "coproprieteId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "copro_tantiemes" ADD CONSTRAINT "copro_tantiemes_keyId_fkey" FOREIGN KEY ("keyId") REFERENCES "copro_keys"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_tantiemes" ADD CONSTRAINT "copro_tantiemes_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "copro_lots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_budgets" ADD CONSTRAINT "copro_budgets_coproprieteId_organizationId_fkey" FOREIGN KEY ("coproprieteId", "organizationId") REFERENCES "coproprietes"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "copro_budget_lines" ADD CONSTRAINT "copro_budget_lines_budgetId_fkey" FOREIGN KEY ("budgetId") REFERENCES "copro_budgets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_budget_lines" ADD CONSTRAINT "copro_budget_lines_keyId_fkey" FOREIGN KEY ("keyId") REFERENCES "copro_keys"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_calls" ADD CONSTRAINT "copro_calls_coproprieteId_organizationId_fkey" FOREIGN KEY ("coproprieteId", "organizationId") REFERENCES "coproprietes"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "copro_calls" ADD CONSTRAINT "copro_calls_budgetId_fkey" FOREIGN KEY ("budgetId") REFERENCES "copro_budgets"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_call_items" ADD CONSTRAINT "copro_call_items_callId_fkey" FOREIGN KEY ("callId") REFERENCES "copro_calls"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_call_items" ADD CONSTRAINT "copro_call_items_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "copro_lots"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_call_items" ADD CONSTRAINT "copro_call_items_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "copro_owners"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_payments" ADD CONSTRAINT "copro_payments_coproprieteId_organizationId_fkey" FOREIGN KEY ("coproprieteId", "organizationId") REFERENCES "coproprietes"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "copro_payments" ADD CONSTRAINT "copro_payments_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "copro_owners"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_reminders" ADD CONSTRAINT "copro_reminders_coproprieteId_organizationId_fkey" FOREIGN KEY ("coproprieteId", "organizationId") REFERENCES "coproprietes"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "copro_reminders" ADD CONSTRAINT "copro_reminders_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "copro_owners"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_invoices" ADD CONSTRAINT "copro_invoices_coproprieteId_organizationId_fkey" FOREIGN KEY ("coproprieteId", "organizationId") REFERENCES "coproprietes"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "copro_invoices" ADD CONSTRAINT "copro_invoices_budgetLineId_fkey" FOREIGN KEY ("budgetLineId") REFERENCES "copro_budget_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_invoices" ADD CONSTRAINT "copro_invoices_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "copro_files"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_tickets" ADD CONSTRAINT "copro_tickets_coproprieteId_organizationId_fkey" FOREIGN KEY ("coproprieteId", "organizationId") REFERENCES "coproprietes"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "copro_tickets" ADD CONSTRAINT "copro_tickets_buildingId_coproprieteId_fkey" FOREIGN KEY ("buildingId", "coproprieteId") REFERENCES "copro_buildings"("id", "coproprieteId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "copro_tickets" ADD CONSTRAINT "copro_tickets_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_tickets" ADD CONSTRAINT "copro_tickets_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_ticket_events" ADD CONSTRAINT "copro_ticket_events_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "copro_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_assemblies" ADD CONSTRAINT "copro_assemblies_coproprieteId_organizationId_fkey" FOREIGN KEY ("coproprieteId", "organizationId") REFERENCES "coproprietes"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "copro_resolutions" ADD CONSTRAINT "copro_resolutions_assemblyId_fkey" FOREIGN KEY ("assemblyId") REFERENCES "copro_assemblies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_resolutions" ADD CONSTRAINT "copro_resolutions_keyId_fkey" FOREIGN KEY ("keyId") REFERENCES "copro_keys"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_votes" ADD CONSTRAINT "copro_votes_resolutionId_fkey" FOREIGN KEY ("resolutionId") REFERENCES "copro_resolutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_votes" ADD CONSTRAINT "copro_votes_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "copro_lots"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_votes" ADD CONSTRAINT "copro_votes_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "copro_owners"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_files" ADD CONSTRAINT "copro_files_coproprieteId_organizationId_fkey" FOREIGN KEY ("coproprieteId", "organizationId") REFERENCES "coproprietes"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "copro_files" ADD CONSTRAINT "copro_files_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "copro_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_files" ADD CONSTRAINT "copro_files_assemblyId_fkey" FOREIGN KEY ("assemblyId") REFERENCES "copro_assemblies"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Row-level security (as in 20261128090000_deploy_health_rls).
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'sigma_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "coproprietes", "copro_buildings", "copro_lots", "copro_owners", "copro_ownerships", "copro_keys", "copro_tantiemes", "copro_budgets", "copro_budget_lines", "copro_calls", "copro_call_items", "copro_payments", "copro_reminders", "copro_invoices", "copro_tickets", "copro_ticket_events", "copro_assemblies", "copro_resolutions", "copro_votes", "copro_files" TO sigma_app';
  END IF;
END $$;

ALTER TABLE "coproprietes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "coproprietes"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_buildings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_buildings"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_lots" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_lots"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_owners" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_owners"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_ownerships" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_ownerships"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_keys" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_keys"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_tantiemes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_tantiemes"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_budgets" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_budgets"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_budget_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_budget_lines"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_calls" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_calls"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_call_items" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_call_items"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_payments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_payments"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_reminders" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_reminders"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_invoices" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_invoices"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_tickets" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_tickets"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_ticket_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_ticket_events"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_assemblies" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_assemblies"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_resolutions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_resolutions"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_votes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_votes"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "copro_files" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "copro_files"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());
