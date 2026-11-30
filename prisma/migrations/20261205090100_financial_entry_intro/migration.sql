-- The introductory commission that applied, kept on the stay's commission entry of the journal (what a statement
-- prints): { nights, commissionBps, normalBps, endsOn, basis }. NULL on every existing entry.

-- AlterTable
ALTER TABLE "financial_entries" ADD COLUMN     "intro" JSONB;

ALTER TABLE "financial_entries" ADD CONSTRAINT "financial_entries_intro_check" CHECK (
  "intro" IS NULL OR ("kind" = 'BOOKING' AND "account" = 'COMMISSION' AND jsonb_typeof("intro") = 'object')
);
