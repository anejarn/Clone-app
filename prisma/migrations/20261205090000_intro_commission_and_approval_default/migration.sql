-- « Offre propriétaires fondateurs » : an introductory commission on a mandate (rate + last day at that rate), kept
-- with the terms of every booking's split; and the organization's default threshold for the owner's approval of the
-- expenses rebilled to them (used when the owner set none). Existing rows keep NULL everywhere: no split, no journal
-- entry and no statement changes.

-- AlterTable
ALTER TABLE "booking_finances" ADD COLUMN     "introCommissionBps" INTEGER,
ADD COLUMN     "introEndsOn" DATE;

-- AlterTable
ALTER TABLE "management_mandates" ADD COLUMN     "introCommissionBps" INTEGER,
ADD COLUMN     "introEndsOn" DATE;

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "expenseApprovalDefaultCents" INTEGER;

-- Both or neither; a rate in basis points; the offer doesn't end before the mandate starts.
ALTER TABLE "management_mandates" ADD CONSTRAINT "management_mandates_intro_check" CHECK (
  (("introCommissionBps" IS NULL) = ("introEndsOn" IS NULL))
  AND ("introCommissionBps" IS NULL OR "introCommissionBps" BETWEEN 0 AND 10000)
  AND ("introEndsOn" IS NULL OR "introEndsOn" >= "startsOn")
);

ALTER TABLE "booking_finances" ADD CONSTRAINT "booking_finances_intro_check" CHECK (
  (("introCommissionBps" IS NULL) = ("introEndsOn" IS NULL))
  AND ("introCommissionBps" IS NULL OR "introCommissionBps" BETWEEN 0 AND 10000)
  AND ("introCommissionBps" IS NULL OR "managementType" = 'MANAGED')
);

ALTER TABLE "organizations" ADD CONSTRAINT "organizations_expense_approval_default_check" CHECK (
  "expenseApprovalDefaultCents" IS NULL OR "expenseApprovalDefaultCents" BETWEEN 0 AND 100000000
);
