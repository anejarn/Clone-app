-- Supervisors: an agent's portfolio of homes (« lot d'appartements »). A supervisor sees and assigns every field task
-- of these homes; an agent without a row keeps to their own tasks (lib/server/operations/supervision.ts).

CREATE TABLE "supervised_listings" (
    "userId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supervised_listings_pkey" PRIMARY KEY ("userId","listingId")
);

CREATE INDEX "supervised_listings_organizationId_listingId_idx" ON "supervised_listings"("organizationId", "listingId");

ALTER TABLE "supervised_listings" ADD CONSTRAINT "supervised_listings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "supervised_listings" ADD CONSTRAINT "supervised_listings_listingId_organizationId_fkey" FOREIGN KEY ("listingId", "organizationId") REFERENCES "listings"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- The supervisor is an AGENT of the home's organization (associés already see every task).
CREATE FUNCTION "supervised_listings_role_check"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "users" WHERE "id" = NEW."userId" AND "organizationId" = NEW."organizationId" AND "role" = 'AGENT' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'supervised_listings_role_check: a supervisor is an AGENT of the home''s organization' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "supervised_listings_role_check" BEFORE INSERT OR UPDATE ON "supervised_listings"
FOR EACH ROW EXECUTE FUNCTION "supervised_listings_role_check"();

-- Row-level security (as in 20261128090000_deploy_health_rls).
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'sigma_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "supervised_listings" TO sigma_app';
  END IF;
END $$;

ALTER TABLE "supervised_listings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "supervised_listings"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());
