-- ---------- V2 completion — rules (hand-written) ----------
-- No legal rule is encoded: the number of proxies per holder is a parameter of the copropriété whose default is « à
-- faire valider par un juriste » (docs/SYNDIC.md); the checks only bound the values to what the application computes.

ALTER TABLE "users" ADD CONSTRAINT "users_portal_locale_check" CHECK ("portalLocale" IS NULL OR "portalLocale" IN ('fr', 'ar', 'en', 'es'));
ALTER TABLE "copro_owners" ADD CONSTRAINT "copro_owners_locale_check" CHECK ("locale" IN ('fr', 'ar', 'en', 'es'));
ALTER TABLE "coproprietes" ADD CONSTRAINT "coproprietes_proxies_check" CHECK ("maxProxiesPerHolder" BETWEEN 1 AND 1000);

-- ---------- Ownership periods (sale of a lot during the year) ----------
ALTER TABLE "copro_ownership_periods" ADD CONSTRAINT "copro_ownership_periods_check" CHECK (
  "shareBps" BETWEEN 1 AND 10000 AND ("startDate" IS NULL OR "startDate" <= "endDate")
);

-- A past owner and its lot are of the same copropriété and organization.
CREATE FUNCTION "copro_ownership_periods_links_check"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "copro_lots" l JOIN "copro_owners" o ON o."coproprieteId" = l."coproprieteId"
    WHERE l."id" = NEW."lotId" AND o."id" = NEW."ownerId" AND l."organizationId" = NEW."organizationId" AND o."organizationId" = NEW."organizationId";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'copro_ownership_periods: rows of another copropriété or organization' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "copro_ownership_periods_links_check" BEFORE INSERT OR UPDATE ON "copro_ownership_periods"
FOR EACH ROW EXECUTE FUNCTION "copro_ownership_periods_links_check"();

-- ---------- Proxies (pouvoirs) ----------
ALTER TABLE "copro_proxies" ADD CONSTRAINT "copro_proxies_check" CHECK (
  ("holderId" IS NULL) <> ("holderName" IS NULL)
  AND ("holderName" IS NULL OR char_length(btrim("holderName")) BETWEEN 2 AND 120)
  AND ("holderId" IS NULL OR "holderId" <> "giverId")
);
-- One active proxy per lot and assembly.
CREATE UNIQUE INDEX "copro_proxies_active_key" ON "copro_proxies" ("assemblyId", "lotId") WHERE "revokedAt" IS NULL;

-- A proxy names an assembly of its copropriété, not closed nor cancelled, and a lot the giver owns; it is never moved
-- to another lot, giver, holder or assembly (only revoked).
CREATE FUNCTION "copro_proxies_links_check"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."assemblyId" IS DISTINCT FROM OLD."assemblyId" OR NEW."lotId" IS DISTINCT FROM OLD."lotId" OR NEW."giverId" IS DISTINCT FROM OLD."giverId"
       OR NEW."holderId" IS DISTINCT FROM OLD."holderId" OR NEW."holderName" IS DISTINCT FROM OLD."holderName" OR NEW."coproprieteId" IS DISTINCT FROM OLD."coproprieteId"
       OR (OLD."revokedAt" IS NOT NULL AND NEW."revokedAt" IS DISTINCT FROM OLD."revokedAt") THEN
      RAISE EXCEPTION 'copro_proxies: a proxy is only revoked, never changed' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  PERFORM 1 FROM "copro_assemblies" a
    WHERE a."id" = NEW."assemblyId" AND a."coproprieteId" = NEW."coproprieteId" AND a."organizationId" = NEW."organizationId" AND a."status" IN ('DRAFT', 'CONVENED');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'copro_proxies: the assembly is of another copropriété, or closed' USING ERRCODE = '23514';
  END IF;
  PERFORM 1 FROM "copro_ownerships" WHERE "lotId" = NEW."lotId" AND "ownerId" = NEW."giverId";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'copro_proxies: the giver owns the lot' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "copro_proxies_links_check" BEFORE INSERT OR UPDATE ON "copro_proxies"
FOR EACH ROW EXECUTE FUNCTION "copro_proxies_links_check"();

-- A vote under a proxy names an active proxy of its lot and assembly, given by the vote's copropriétaire; while a lot
-- has an active proxy for the assembly, only its holder votes for it (the application checks it too).
CREATE FUNCTION "copro_votes_proxy_check"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  assembly TEXT;
BEGIN
  SELECT r."assemblyId" INTO assembly FROM "copro_resolutions" r WHERE r."id" = NEW."resolutionId";
  IF NEW."proxyId" IS NOT NULL THEN
    PERFORM 1 FROM "copro_proxies" p
      WHERE p."id" = NEW."proxyId" AND p."assemblyId" = assembly AND p."lotId" = NEW."lotId" AND p."giverId" = NEW."ownerId" AND p."revokedAt" IS NULL FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'copro_votes_proxy_check: no active proxy for this lot and assembly' USING ERRCODE = '23514';
    END IF;
  ELSE
    PERFORM 1 FROM "copro_proxies" p WHERE p."assemblyId" = assembly AND p."lotId" = NEW."lotId" AND p."revokedAt" IS NULL FOR SHARE;
    IF FOUND THEN
      RAISE EXCEPTION 'copro_votes_proxy_check: this lot gave a proxy, its holder votes' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "copro_votes_proxy_check" BEFORE INSERT ON "copro_votes" FOR EACH ROW EXECUTE FUNCTION "copro_votes_proxy_check"();

-- ---------- Services for the owners of managed homes ----------
-- A request is at a lot of a copropriété (its copropriétaire) or at a managed home (its owner), never both; only an
-- owner's request can be deducted from a statement; a monitoring visit (a plan) is at a lot.
ALTER TABLE "resident_requests" ADD CONSTRAINT "resident_requests_place_check" CHECK (
  (
    ("coproprieteId" IS NOT NULL AND "lotId" IS NOT NULL AND "coproOwnerId" IS NOT NULL AND "listingId" IS NULL AND "ownerUserId" IS NULL AND "billing" = 'DIRECT')
    OR ("coproprieteId" IS NULL AND "lotId" IS NULL AND "coproOwnerId" IS NULL AND "listingId" IS NOT NULL AND "ownerUserId" IS NOT NULL AND "planId" IS NULL)
  )
  AND ("expenseId" IS NULL OR "billing" = 'OWNER_STATEMENT')
  AND ("partnerPaidAt" IS NULL OR ("partnerId" IS NOT NULL AND "status" = 'DONE'))
);

CREATE OR REPLACE FUNCTION "resident_owner_check"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."lotId" IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM "copro_ownerships" WHERE "lotId" = NEW."lotId" AND "ownerId" = NEW."coproOwnerId";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'resident_owner_check: the resident owns the apartment' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

-- The owner of a request at a managed home is that home's owner (an OWNER account of the organization).
CREATE FUNCTION "resident_listing_owner_check"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."listingId" IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM "listings" l JOIN "users" u ON u."id" = l."ownerId"
    WHERE l."id" = NEW."listingId" AND l."organizationId" = NEW."organizationId" AND l."ownerId" = NEW."ownerUserId" AND u."role" = 'OWNER';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'resident_listing_owner_check: the owner owns the home' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "resident_requests_listing_owner_check" BEFORE INSERT OR UPDATE OF "listingId", "ownerUserId" ON "resident_requests"
FOR EACH ROW EXECUTE FUNCTION "resident_listing_owner_check"();
