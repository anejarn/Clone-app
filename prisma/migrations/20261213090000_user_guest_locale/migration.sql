-- The language a guest account last chose on the site: kept on the account (until now only in a cookie).
ALTER TABLE "users" ADD COLUMN "guestLocale" TEXT;
ALTER TABLE "users" ADD CONSTRAINT "users_guest_locale_check" CHECK ("guestLocale" IS NULL OR "guestLocale" IN ('fr', 'es', 'en', 'it', 'nl', 'de', 'ar'));
