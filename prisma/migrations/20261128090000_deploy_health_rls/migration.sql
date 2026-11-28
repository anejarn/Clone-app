-- Deployment (V1 « Avant la mise en ligne »): worker heartbeat for GET /api/health, and PostgreSQL row-level security
-- on every organization-scoped table (docs/DEPLOIEMENT.md, « Isolation des organisations dans la base »).

-- CreateTable
CREATE TABLE "worker_heartbeats" (
    "worker" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "beatAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "worker_heartbeats_pkey" PRIMARY KEY ("worker")
);

-- CreateIndex
CREATE INDEX "worker_heartbeats_beatAt_idx" ON "worker_heartbeats"("beatAt");

-- Row-level security. The organization of the current transaction is the setting app.organization_id, set with
-- set_config(..., true) (SET LOCAL) by lib/server/rls.ts. Policies are ENABLEd, not FORCEd: the tables' owner (the
-- role that runs migrations, the seed and the worker) bypasses them, as do superusers. They apply to the role
-- sigma_app (NOLOGIN, no BYPASSRLS), which the data layer switches to (SET LOCAL ROLE) inside an organization-scoped
-- transaction when DATABASE_RLS=on. No setting, or an empty one: no row is visible and no row can be written.
CREATE OR REPLACE FUNCTION app_current_organization_id() RETURNS text
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT nullif(current_setting('app.organization_id', true), '') $$;

-- The role: created when the migrating role may (CREATEROLE or superuser); else created by hand once
-- (docs/DEPLOIEMENT.md). Roles are shared by every database of the server.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sigma_app') THEN
    CREATE ROLE sigma_app NOLOGIN NOBYPASSRLS;
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'sigma_app not created (no CREATEROLE): see docs/DEPLOIEMENT.md';
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'sigma_app') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA public TO sigma_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sigma_app';
    EXECUTE 'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO sigma_app';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sigma_app';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO sigma_app';
    -- The connecting role may switch to sigma_app (SET LOCAL ROLE) inside a scoped transaction.
    BEGIN
      EXECUTE format('GRANT sigma_app TO %I', current_user);
    EXCEPTION WHEN insufficient_privilege OR invalid_grant_operation THEN
      RAISE NOTICE 'GRANT sigma_app TO % failed: see docs/DEPLOIEMENT.md', current_user;
    END;
  END IF;
END $$;

-- The organizations themselves: a scoped transaction sees only its own.
ALTER TABLE "organizations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "organizations"
  USING ("id" = app_current_organization_id())
  WITH CHECK ("id" = app_current_organization_id());


ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "audit_logs"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "automatic_messages" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "automatic_messages"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "booking_finances" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "booking_finances"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "booking_tourist_taxes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "booking_tourist_taxes"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "bookings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "bookings"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "channel_conflicts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "channel_conflicts"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "channel_feeds" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "channel_feeds"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "channel_sync_runs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "channel_sync_runs"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "checklist_templates" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "checklist_templates"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "conversations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "conversations"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "expenses" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "expenses"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "finance_month_closings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "finance_month_closings"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "financial_entries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "financial_entries"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "guest_flags" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "guest_flags"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "guide_access_codes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "guide_access_codes"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "guide_links" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "guide_links"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "guide_photos" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "guide_photos"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "guide_recommendations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "guide_recommendations"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "identity_purges" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "identity_purges"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "inbound_emails" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "inbound_emails"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "invitations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "invitations"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "listing_guides" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "listing_guides"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "listing_tourist_tax_rates" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "listing_tourist_tax_rates"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "listings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "listings"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "message_templates" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "message_templates"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "messages" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "messages"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "online_checkins" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "online_checkins"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "owner_documents" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "owner_documents"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "owner_payouts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "owner_payouts"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "owner_statements" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "owner_statements"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "partners" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "partners"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "price_reminders" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "price_reminders"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "price_rule_listings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "price_rule_listings"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "price_rules" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "price_rules"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "reviews" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "reviews"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "service_requests" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "service_requests"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "services" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "services"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "task_checklist_items" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "task_checklist_items"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "task_photos" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "task_photos"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "task_sync_operations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "task_sync_operations"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "tasks" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "tasks"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "ticket_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "ticket_events"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "ticket_photos" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "ticket_photos"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "tickets" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "tickets"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "tourist_tax_rates" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "tourist_tax_rates"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "traveler_documents" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "traveler_documents"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "travelers" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "travelers"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "upsell_offers" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "upsell_offers"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "upsell_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "upsell_settings"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "wishlist_items" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "wishlist_items"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());

ALTER TABLE "wishlists" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "wishlists"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());
