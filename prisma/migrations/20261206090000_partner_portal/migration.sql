-- ---------- V2-2: portail partenaires ----------
-- A conciergerie partner's account (role PARTNER) linked to one partner of its organization, the invitations to it,
-- the way a request is assigned in the partner's space (PORTAL), and on each request: whether the partner sees the
-- guest's phone, the reason of a refusal from the space, the payment of the partner's price. No new table: every
-- column is on a table already confined to its organization by row-level security (20261202090000_rls_enforced).
-- The rules that name the new enum values are in 20261206090100_partner_portal_rules (Postgres lets a transaction
-- use a value added by ALTER TYPE … ADD VALUE only once it is committed).

-- AlterEnum
ALTER TYPE "PartnerChannel" ADD VALUE 'PORTAL';

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'PARTNER';

-- AlterTable
ALTER TABLE "invitations" ADD COLUMN     "partnerId" TEXT;

-- AlterTable
ALTER TABLE "service_requests" ADD COLUMN     "guestPhoneShared" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "partnerPaidAt" TIMESTAMP(3),
ADD COLUMN     "partnerPaidById" TEXT,
ADD COLUMN     "refusalReason" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "partnerId" TEXT;

-- CreateIndex
CREATE INDEX "invitations_partnerId_idx" ON "invitations"("partnerId");

-- CreateIndex
CREATE INDEX "service_requests_organizationId_partnerId_serviceDate_idx" ON "service_requests"("organizationId", "partnerId", "serviceDate");

-- CreateIndex
CREATE INDEX "users_partnerId_idx" ON "users"("partnerId");

-- AddForeignKey: a partner's account and its invitations are always in the partner's organization.
ALTER TABLE "users" ADD CONSTRAINT "users_partnerId_organizationId_fkey" FOREIGN KEY ("partnerId", "organizationId") REFERENCES "partners"("id", "organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_partnerId_organizationId_fkey" FOREIGN KEY ("partnerId", "organizationId") REFERENCES "partners"("id", "organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- The paid mark and the refusal reason: both or neither, bounded (NULL-safe: each nullable column tested first).
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_partner_paid_check" CHECK (
  (("partnerPaidAt" IS NULL) = ("partnerPaidById" IS NULL))
  AND ("partnerPaidAt" IS NULL OR ("status" = 'DONE' AND "partnerTotalCents" IS NOT NULL))
);
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_refusal_reason_check" CHECK (
  "refusalReason" IS NULL OR ("status" = 'REFUSED' AND char_length(btrim("refusalReason")) BETWEEN 1 AND 500)
);
