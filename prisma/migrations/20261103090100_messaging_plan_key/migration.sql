-- Lot 8: what an automatic message's plan was made from (dates and times), to re-plan it when they change.

-- AlterTable
ALTER TABLE "automatic_messages" ADD COLUMN     "planKey" TEXT NOT NULL DEFAULT '';

