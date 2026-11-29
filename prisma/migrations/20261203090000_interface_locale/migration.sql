-- The back-office's language, per member (« Avant la mise en ligne »: team interface in French, Arabic and English).
-- No new policy: the column is on "users", whose row-level security (20261202090000_rls_enforced) already lets the
-- application change only a guest or a member of the request's organization.
ALTER TABLE "users" ADD COLUMN "interfaceLocale" TEXT NOT NULL DEFAULT 'fr';
ALTER TABLE "users" ADD CONSTRAINT "users_interface_locale_check" CHECK ("interfaceLocale" IN ('fr', 'ar', 'en'));
