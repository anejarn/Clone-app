-- Guest site in seven languages (fr, es, en, it, nl, de, ar): a home's title and description in the other guest
-- languages, next to the French columns. JSON objects { es, en, it, nl, de, ar } read by lib/i18n/localized.ts
-- (missing language: English, then French). No new policy: the columns are on "listings", whose row-level security
-- (20261202090000_rls_enforced) already confines every read and write to the request's organization.
ALTER TABLE "listings" ADD COLUMN     "descriptionTranslations" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "titleTranslations" JSONB NOT NULL DEFAULT '{}';

ALTER TABLE "listings" ADD CONSTRAINT "listings_translations_check"
  CHECK (jsonb_typeof("titleTranslations") = 'object' AND jsonb_typeof("descriptionTranslations") = 'object');

-- The AI drafts (Lot 13) can now be written in every guest language: Italian, Dutch and German join the list.
ALTER TABLE "ai_listing_drafts" DROP CONSTRAINT "ai_listing_drafts_locale_check";
ALTER TABLE "ai_listing_drafts" ADD CONSTRAINT "ai_listing_drafts_locale_check"
  CHECK ("locale" IN ('fr', 'en', 'es', 'it', 'nl', 'de', 'ar', 'zh', 'ko', 'ja'));

-- A draft already accepted in a guest language is the home's validated text in that language: it becomes the
-- home's translation (the latest accepted one per home and language).
UPDATE "listings" l
SET "titleTranslations" = v.titles, "descriptionTranslations" = v.descriptions
FROM (
  SELECT d."listingId", jsonb_object_agg(d."locale", d."title") AS titles, jsonb_object_agg(d."locale", d."description") AS descriptions
  FROM (
    SELECT DISTINCT ON ("listingId", "locale") "listingId", "locale", "title", "description"
    FROM "ai_listing_drafts"
    WHERE "status" = 'ACCEPTED' AND "locale" IN ('en', 'es', 'it', 'nl', 'de', 'ar')
    ORDER BY "listingId", "locale", "reviewedAt" DESC NULLS LAST, "createdAt" DESC
  ) d
  GROUP BY d."listingId"
) v
WHERE v."listingId" = l."id";
