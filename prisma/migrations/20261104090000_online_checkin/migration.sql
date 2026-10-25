-- Lot 9a: the guest's online check-in before arrival. The fiches the guest types are travelers rows like the team's
-- (one identity envelope each, documents encrypted before storage), marked submittedOnline and « à vérifier » until a
-- team member validates the check-in (verifiedAt). online_checkins holds, per stay, the estimated arrival time, the
-- house rules signed (text, language and SHA-256 in clear; the typed name, a salted hash of the IP and the user agent
-- in one identity envelope), when it was sent and when it was validated.
-- AlterTable
ALTER TABLE "travelers" ADD COLUMN     "submittedOnline" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "verifiedAt" TIMESTAMP(3),
ADD COLUMN     "verifiedById" TEXT;

-- CreateTable
CREATE TABLE "online_checkins" (
    "bookingId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "arrivalMinutes" INTEGER,
    "locale" TEXT NOT NULL,
    "rulesText" TEXT,
    "rulesLocale" TEXT,
    "rulesHash" TEXT,
    "signedAt" TIMESTAMP(3),
    "signatureEnc" TEXT,
    "submittedAt" TIMESTAMP(3),
    "validatedAt" TIMESTAMP(3),
    "validatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "online_checkins_pkey" PRIMARY KEY ("bookingId")
);

-- CreateIndex
CREATE INDEX "online_checkins_organizationId_submittedAt_idx" ON "online_checkins"("organizationId", "submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "online_checkins_bookingId_organizationId_key" ON "online_checkins"("bookingId", "organizationId");

-- AddForeignKey
ALTER TABLE "online_checkins" ADD CONSTRAINT "online_checkins_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_checkins" ADD CONSTRAINT "online_checkins_bookingId_organizationId_fkey" FOREIGN KEY ("bookingId", "organizationId") REFERENCES "bookings"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------- Checks ----------

-- A guest's fiche is never declared before the team has checked it.
ALTER TABLE "travelers" ADD CONSTRAINT "travelers_verification_check"
  CHECK (("verifiedAt" IS NULL OR "verifiedById" IS NOT NULL)
    AND (NOT "submittedOnline" OR "declaredAt" IS NULL OR "verifiedAt" IS NOT NULL));

-- The signature is all there or not at all; its personal part only as an envelope; sent means signed.
ALTER TABLE "online_checkins" ADD CONSTRAINT "online_checkins_check"
  CHECK (("arrivalMinutes" IS NULL OR "arrivalMinutes" BETWEEN 0 AND 1439)
    AND "locale" ~ '^[a-z]{2}$'
    AND (("signedAt" IS NULL AND "signatureEnc" IS NULL AND "rulesHash" IS NULL AND "rulesText" IS NULL AND "rulesLocale" IS NULL)
      OR ("signedAt" IS NOT NULL AND "rulesText" IS NOT NULL AND "rulesLocale" ~ '^[a-z]{2}$'
        AND "rulesHash" ~ '^[0-9a-f]{64}$'
        AND "signatureEnc" ~ '^v1\.[0-9a-f]{8}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]+$'))
    AND ("rulesText" IS NULL OR char_length("rulesText") <= 10000)
    AND ("submittedAt" IS NULL OR "signedAt" IS NOT NULL)
    AND ("validatedAt" IS NULL OR "validatedById" IS NOT NULL));

-- ---------- Triggers ----------

-- Owner blocks have no guest, hence no check-in.
CREATE FUNCTION "online_checkins_booking_check"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "bookings" WHERE "id" = NEW."bookingId" AND "source" <> 'OWNER';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'online_checkins_booking_check: an owner block has no check-in' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "online_checkins_booking_check" BEFORE INSERT OR UPDATE OF "bookingId" ON "online_checkins"
FOR EACH ROW EXECUTE FUNCTION "online_checkins_booking_check"();
