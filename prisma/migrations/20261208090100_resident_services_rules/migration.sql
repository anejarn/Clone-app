-- ---------- V2-6: services aux résidents — rules (hand-written) ----------
-- Separate from 20261208090000_resident_services, which added the LedgerKind value RESIDENT_SERVICE (usable once
-- committed). Amounts are centimes of dirham. The checks bound the values to what lib/resident/ computes with.

-- A task is at a home (listingId) or at a resident's apartment (residentRequestId), never both, never neither; a
-- resident's task is never generated from a stay.
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_place_check" CHECK (
  ("listingId" IS NULL) <> ("residentRequestId" IS NULL) AND ("residentRequestId" IS NULL OR "bookingId" IS NULL)
);

-- The organization's parameters of the residents' services.
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_resident_check" CHECK (
  "residentLeadHours" BETWEEN 0 AND 720
  AND "residentCancelNoticeHours" BETWEEN 0 AND 720
  AND "residentQuoteValidityDays" BETWEEN 1 AND 90
  AND jsonb_typeof("residentSlots") = 'array'
  AND jsonb_array_length("residentSlots") BETWEEN 1 AND 8
);

-- Catalogue: a maintenance offer has no price (devis); every other one has its price; a cleaning package its duration,
-- a monitoring plan its visits per month; the cost never exceeds the price.
ALTER TABLE "resident_offers" ADD CONSTRAINT "resident_offers_check" CHECK (
  jsonb_typeof("label") = 'object' AND jsonb_typeof("description") = 'object' AND jsonb_typeof("checklist") = 'array'
  AND ("kind" = 'MAINTENANCE') = ("priceCents" IS NULL)
  AND ("priceCents" IS NULL OR "priceCents" BETWEEN 0 AND 100000000)
  AND "costCents" BETWEEN 0 AND 100000000
  AND ("priceCents" IS NULL OR "costCents" <= "priceCents")
  AND ("kind" = 'CLEANING') = ("durationMinutes" IS NOT NULL)
  AND ("durationMinutes" IS NULL OR "durationMinutes" BETWEEN 30 AND 720)
  AND ("kind" = 'MONITORING') = ("visitsPerMonth" IS NOT NULL)
  AND ("visitsPerMonth" IS NULL OR "visitsPerMonth" BETWEEN 1 AND 8)
);

ALTER TABLE "resident_plans" ADD CONSTRAINT "resident_plans_check" CHECK (
  "visitsPerMonth" BETWEEN 1 AND 8
  AND "visitPriceCents" BETWEEN 0 AND 100000000
  AND "visitCostCents" BETWEEN 0 AND "visitPriceCents"
  AND ("endedOn" IS NULL OR "endedOn" >= "startsOn")
  AND char_length("notes") <= 2000
);

-- A request: its totals all null (devis to come) or all set with margin = sale − cost ≥ 0; a request past the devis has
-- its totals; status timestamps follow the status; a monitoring visit belongs to a plan (and only it); payment fields
-- go together.
ALTER TABLE "resident_requests" ADD CONSTRAINT "resident_requests_price_check" CHECK (
  (("saleTotalCents" IS NULL) AND ("costTotalCents" IS NULL) AND ("marginCents" IS NULL))
  OR ("saleTotalCents" BETWEEN 0 AND 100000000 AND "costTotalCents" >= 0 AND "marginCents" >= 0 AND "marginCents" = "saleTotalCents" - "costTotalCents")
);
ALTER TABLE "resident_requests" ADD CONSTRAINT "resident_requests_status_check" CHECK (
  ("status" NOT IN ('ACCEPTED', 'SCHEDULED', 'DONE') OR "saleTotalCents" IS NOT NULL)
  AND ("status" <> 'QUOTED' OR "quotedAt" IS NOT NULL)
  AND ("status" <> 'DONE') = ("doneAt" IS NULL)
  AND ("status" <> 'DECLINED') = ("declinedAt" IS NULL)
  AND ("status" <> 'CANCELLED') = ("cancelledAt" IS NULL)
  AND ("status" NOT IN ('SCHEDULED', 'DONE') OR ("serviceDate" IS NOT NULL AND "startMinutes" IS NOT NULL AND "endMinutes" IS NOT NULL))
);
ALTER TABLE "resident_requests" ADD CONSTRAINT "resident_requests_fields_check" CHECK (
  char_length(btrim("title")) BETWEEN 1 AND 160
  AND char_length("description") <= 4000
  AND char_length("workNote") <= 4000
  AND char_length("internalNote") <= 2000
  AND ("cancelReason" IS NULL OR char_length("cancelReason") <= 500)
  AND "quantity" BETWEEN 1 AND 50
  AND ("startMinutes" IS NULL OR "startMinutes" BETWEEN 0 AND 1439)
  AND ("endMinutes" IS NULL OR ("startMinutes" IS NOT NULL AND "endMinutes" > "startMinutes" AND "endMinutes" <= 1440))
  AND ("kind" = 'MONITORING') = ("planId" IS NOT NULL)
  AND ("paidAt" IS NULL) = ("paymentMethod" IS NULL)
  AND ("paidAt" IS NULL OR "status" = 'DONE')
  AND "locale" IN ('fr', 'ar', 'en', 'es')
);

-- The copropriétaire of a request or plan owns its lot (any share), in the same copropriété (the composite keys already
-- keep the lot, the owner and the copropriété together).
CREATE FUNCTION "resident_owner_check"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "copro_ownerships" WHERE "lotId" = NEW."lotId" AND "ownerId" = NEW."coproOwnerId";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'resident_owner_check: the resident owns the apartment' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "resident_requests_owner_check" BEFORE INSERT OR UPDATE OF "lotId", "coproOwnerId" ON "resident_requests"
FOR EACH ROW EXECUTE FUNCTION "resident_owner_check"();
CREATE TRIGGER "resident_plans_owner_check" BEFORE INSERT OR UPDATE OF "lotId", "coproOwnerId" ON "resident_plans"
FOR EACH ROW EXECUTE FUNCTION "resident_owner_check"();

ALTER TABLE "resident_quotes" ADD CONSTRAINT "resident_quotes_check" CHECK (
  "number" >= 1
  AND jsonb_typeof("lines") = 'array' AND jsonb_array_length("lines") BETWEEN 1 AND 30
  AND "totalCents" BETWEEN 0 AND 100000000
  AND "costTotalCents" >= 0
  AND "marginCents" >= 0
  AND "marginCents" = "totalCents" - "costTotalCents"
  AND char_length("note") <= 2000
  AND ("status" = 'SENT') = ("decidedAt" IS NULL)
);
-- At most one devis waiting for the resident's answer per request.
CREATE UNIQUE INDEX "resident_quotes_one_sent_key" ON "resident_quotes" ("requestId") WHERE "status" = 'SENT';

ALTER TABLE "resident_files" ADD CONSTRAINT "resident_files_check" CHECK (
  "fileKey" LIKE 'residents/%' AND "sizeBytes" > 0 AND "contentType" IN ('image/jpeg', 'image/png', 'image/webp')
);

-- The journal: a resident's service is posted under RESIDENT_SERVICE only, with its request, on the conciergerie's two
-- accounts (margin, cost), for no home and no owner: it is the organization's revenue from the resident, never an
-- owner's money and never a copropriété's (copro_* is not the organization's journal).
ALTER TABLE "financial_entries" ADD CONSTRAINT "financial_entries_resident_check" CHECK (
  ("kind" = 'RESIDENT_SERVICE') = ("residentRequestId" IS NOT NULL)
  AND ("kind" <> 'RESIDENT_SERVICE' OR ("account" IN ('SERVICE_MARGIN', 'SERVICE_PARTNER_COST') AND "listingId" IS NULL AND "ownerId" IS NULL AND "bookingId" IS NULL AND "serviceRequestId" IS NULL))
);
