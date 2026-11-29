-- Row-level security enforced for every request (TACHES « Avant la mise en ligne », docs/DEPLOIEMENT.md « Isolation
-- des organisations dans la base »). Completes 20261128090000_deploy_health_rls, whose policies cover every table that
-- has an organizationId, with the tables that have none. As before: policies ENABLEd, not FORCEd (the owner role —
-- migrations, seed, worker, the documented bypasses — is not subject to them); they bind the role sigma_app, which
-- lib/server/db-scope.ts switches to for every query of the web server when DATABASE_RLS=on.

-- Children of a listing (no organizationId of their own): visible and writable only through a listing of the current
-- organization.
ALTER TABLE "photos" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "photos"
  USING (EXISTS (SELECT 1 FROM "listings" l WHERE l."id" = "photos"."listingId" AND l."organizationId" = app_current_organization_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM "listings" l WHERE l."id" = "photos"."listingId" AND l."organizationId" = app_current_organization_id()));

ALTER TABLE "listing_amenities" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "listing_amenities"
  USING (EXISTS (SELECT 1 FROM "listings" l WHERE l."id" = "listing_amenities"."listingId" AND l."organizationId" = app_current_organization_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM "listings" l WHERE l."id" = "listing_amenities"."listingId" AND l."organizationId" = app_current_organization_id()));

-- Accounts (Better Auth's users). Better Auth itself uses the owner connection (systemDb). A user belongs to one
-- organization (staff, owners) or to none (guests, who book on the public site): rows stay readable by every scope
-- (bookings, reviews and conversations show the guest's name; an e-mail is unique across the platform), but the
-- application can create, change or remove only a guest or a member of its own organization.
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "users_read" ON "users" FOR SELECT USING (true);
CREATE POLICY "users_insert" ON "users" FOR INSERT
  WITH CHECK ("organizationId" IS NULL OR "organizationId" = app_current_organization_id());
CREATE POLICY "users_update" ON "users" FOR UPDATE
  USING ("organizationId" IS NULL OR "organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" IS NULL OR "organizationId" = app_current_organization_id());
CREATE POLICY "users_delete" ON "users" FOR DELETE
  USING ("organizationId" IS NULL OR "organizationId" = app_current_organization_id());

-- Sessions, credentials and second factors: only those of a guest or of a member of the current organization (the
-- associés revoke a member's sessions, reset a second factor; an invitation creates a password).
ALTER TABLE "sessions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "sessions"
  USING (EXISTS (SELECT 1 FROM "users" u WHERE u."id" = "sessions"."userId" AND (u."organizationId" IS NULL OR u."organizationId" = app_current_organization_id())))
  WITH CHECK (EXISTS (SELECT 1 FROM "users" u WHERE u."id" = "sessions"."userId" AND (u."organizationId" IS NULL OR u."organizationId" = app_current_organization_id())));

ALTER TABLE "accounts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "accounts"
  USING (EXISTS (SELECT 1 FROM "users" u WHERE u."id" = "accounts"."userId" AND (u."organizationId" IS NULL OR u."organizationId" = app_current_organization_id())))
  WITH CHECK (EXISTS (SELECT 1 FROM "users" u WHERE u."id" = "accounts"."userId" AND (u."organizationId" IS NULL OR u."organizationId" = app_current_organization_id())));

ALTER TABLE "two_factors" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "two_factors"
  USING (EXISTS (SELECT 1 FROM "users" u WHERE u."id" = "two_factors"."userId" AND (u."organizationId" IS NULL OR u."organizationId" = app_current_organization_id())))
  WITH CHECK (EXISTS (SELECT 1 FROM "users" u WHERE u."id" = "two_factors"."userId" AND (u."organizationId" IS NULL OR u."organizationId" = app_current_organization_id())));

-- Tables the application never touches as sigma_app: Better Auth's verification values, the worker's bookkeeping, the
-- migrations history (read by the health check on the owner role). Shared reference data (amenities, places) stays
-- readable by every organization but is written by migrations and the seed only. TRUNCATE ignores row-level security:
-- sigma_app may truncate nothing.
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'sigma_app') THEN
    EXECUTE 'REVOKE ALL ON "verifications", "scheduled_jobs", "worker_heartbeats", "_prisma_migrations" FROM sigma_app';
    EXECUTE 'REVOKE INSERT, UPDATE, DELETE ON "amenities", "places" FROM sigma_app';
    EXECUTE 'REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM sigma_app';
  END IF;
END $$;
