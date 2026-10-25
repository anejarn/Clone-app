-- Lot 9b: a request for an early check-in or a late check-out keeps which one it is (snapshot of the service's
-- stayAdjustment), so that a later change of the catalogue never changes what was asked; such a request is one unit
-- for one person.
-- AlterTable
ALTER TABLE "service_requests" ADD COLUMN     "stayAdjustment" "StayAdjustment";

ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_stay_adjust_check" CHECK ("stayAdjustment" IS NULL OR ("quantity" = 1 AND "persons" = 1));
