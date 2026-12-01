-- ---------- V2-5: syndic — foreign keys inside a copropriété cascade ----------
-- Deleting a copropriété (an associé never does it from the interface; the demo reset and the tests do) removes its rows
-- in one statement. PostgreSQL checks NO ACTION keys of cascaded deletes at the end of each nested delete, so the
-- references between rows of the same copropriété (an item's lot and owner, a vote's lot and owner, a payment's owner,
-- a budget line's key…) cascade too. The application still refuses to delete a lot that has calls or votes
-- (lib/server/syndic/setup.ts deleteLot) and never deletes a copropriétaire, a key, a payment or a vote; votes stay
-- immutable (copro_votes_immutable lets a delete through only once their copropriété is gone).

-- DropForeignKey
ALTER TABLE "copro_budget_lines" DROP CONSTRAINT "copro_budget_lines_keyId_fkey";

-- DropForeignKey
ALTER TABLE "copro_call_items" DROP CONSTRAINT "copro_call_items_lotId_fkey";

-- DropForeignKey
ALTER TABLE "copro_call_items" DROP CONSTRAINT "copro_call_items_ownerId_fkey";

-- DropForeignKey
ALTER TABLE "copro_calls" DROP CONSTRAINT "copro_calls_budgetId_fkey";

-- DropForeignKey
ALTER TABLE "copro_keys" DROP CONSTRAINT "copro_keys_buildingId_coproprieteId_fkey";

-- DropForeignKey
ALTER TABLE "copro_lots" DROP CONSTRAINT "copro_lots_buildingId_coproprieteId_fkey";

-- DropForeignKey
ALTER TABLE "copro_payments" DROP CONSTRAINT "copro_payments_ownerId_fkey";

-- DropForeignKey
ALTER TABLE "copro_reminders" DROP CONSTRAINT "copro_reminders_ownerId_fkey";

-- DropForeignKey
ALTER TABLE "copro_resolutions" DROP CONSTRAINT "copro_resolutions_keyId_fkey";

-- DropForeignKey
ALTER TABLE "copro_tickets" DROP CONSTRAINT "copro_tickets_buildingId_coproprieteId_fkey";

-- DropForeignKey
ALTER TABLE "copro_votes" DROP CONSTRAINT "copro_votes_lotId_fkey";

-- DropForeignKey
ALTER TABLE "copro_votes" DROP CONSTRAINT "copro_votes_ownerId_fkey";

-- AddForeignKey
ALTER TABLE "copro_lots" ADD CONSTRAINT "copro_lots_buildingId_coproprieteId_fkey" FOREIGN KEY ("buildingId", "coproprieteId") REFERENCES "copro_buildings"("id", "coproprieteId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "copro_keys" ADD CONSTRAINT "copro_keys_buildingId_coproprieteId_fkey" FOREIGN KEY ("buildingId", "coproprieteId") REFERENCES "copro_buildings"("id", "coproprieteId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "copro_budget_lines" ADD CONSTRAINT "copro_budget_lines_keyId_fkey" FOREIGN KEY ("keyId") REFERENCES "copro_keys"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_calls" ADD CONSTRAINT "copro_calls_budgetId_fkey" FOREIGN KEY ("budgetId") REFERENCES "copro_budgets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_call_items" ADD CONSTRAINT "copro_call_items_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "copro_lots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_call_items" ADD CONSTRAINT "copro_call_items_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "copro_owners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_payments" ADD CONSTRAINT "copro_payments_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "copro_owners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_reminders" ADD CONSTRAINT "copro_reminders_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "copro_owners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_tickets" ADD CONSTRAINT "copro_tickets_buildingId_coproprieteId_fkey" FOREIGN KEY ("buildingId", "coproprieteId") REFERENCES "copro_buildings"("id", "coproprieteId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "copro_resolutions" ADD CONSTRAINT "copro_resolutions_keyId_fkey" FOREIGN KEY ("keyId") REFERENCES "copro_keys"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_votes" ADD CONSTRAINT "copro_votes_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "copro_lots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copro_votes" ADD CONSTRAINT "copro_votes_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "copro_owners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

