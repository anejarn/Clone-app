-- ---------- V2-5: syndic de copropriété — rules (hand-written) ----------
-- Separate from 20261207090000_syndic, which added the role COOWNER (usable once committed). Every legal parameter is a
-- column with a default « à faire valider par un juriste » (docs/SYNDIC.md); the checks below only bound the values to
-- what the application can compute with, they encode no legal rule.

-- A COOWNER invitation (and only it) names the copropriétaire it is for.
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_coowner_check" CHECK (("role" = 'COOWNER') = ("coproOwnerId" IS NOT NULL));

-- A copropriétaire's account is a COOWNER of the copropriété's organization.
CREATE FUNCTION "copro_owners_user_check"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."userId" IS NOT NULL THEN
    PERFORM 1 FROM "users" WHERE "id" = NEW."userId" AND "organizationId" = NEW."organizationId" AND "role" = 'COOWNER' FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'copro_owners_user_check: a copropriétaire''s account is a COOWNER of its organization' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "copro_owners_user_check" BEFORE INSERT OR UPDATE OF "userId", "organizationId" ON "copro_owners"
FOR EACH ROW EXECUTE FUNCTION "copro_owners_user_check"();

-- Parameters of a copropriété: bounded, never a legal rule.
ALTER TABLE "coproprietes" ADD CONSTRAINT "coproprietes_settings_check" CHECK (
  char_length(btrim("name")) BETWEEN 2 AND 160
  AND "callsPerYear" IN (1, 2, 3, 4, 6, 12)
  AND "worksFundBps" BETWEEN 0 AND 10000
  AND "paymentDueDays" BETWEEN 0 AND 365
  AND "reminderDelaysDays" IS NOT NULL AND cardinality("reminderDelaysDays") BETWEEN 1 AND 5
  AND "quorumBps" BETWEEN 0 AND 10000
  AND "noticeDays" BETWEEN 0 AND 365
  AND "absoluteThresholdBps" BETWEEN 1 AND 10000
  AND "qualifiedThresholdBps" BETWEEN 1 AND 10000
  AND "doubleThresholdBps" BETWEEN 1 AND 10000
  AND "doubleHeadcountBps" BETWEEN 1 AND 10000
);

ALTER TABLE "copro_lots" ADD CONSTRAINT "copro_lots_check" CHECK (
  char_length(btrim("number")) BETWEEN 1 AND 40 AND ("surfaceM2" IS NULL OR "surfaceM2" > 0) AND ("floor" IS NULL OR "floor" BETWEEN -10 AND 200)
);
ALTER TABLE "copro_ownerships" ADD CONSTRAINT "copro_ownerships_share_check" CHECK ("shareBps" BETWEEN 1 AND 10000);
ALTER TABLE "copro_keys" ADD CONSTRAINT "copro_keys_total_check" CHECK ("totalTantiemes" BETWEEN 1 AND 10000000);
ALTER TABLE "copro_tantiemes" ADD CONSTRAINT "copro_tantiemes_check" CHECK ("tantiemes" BETWEEN 0 AND 10000000);
-- One general key (charges générales) per copropriété.
CREATE UNIQUE INDEX "copro_keys_general_key" ON "copro_keys" ("coproprieteId") WHERE "kind" = 'GENERAL';

ALTER TABLE "copro_budgets" ADD CONSTRAINT "copro_budgets_check" CHECK ("year" BETWEEN 2000 AND 2200 AND "worksFundBps" BETWEEN 0 AND 10000);
ALTER TABLE "copro_budget_lines" ADD CONSTRAINT "copro_budget_lines_check" CHECK ("amountCents" BETWEEN 0 AND 100000000000 AND char_length(btrim("label")) BETWEEN 1 AND 160);

ALTER TABLE "copro_calls" ADD CONSTRAINT "copro_calls_check" CHECK (
  "dueDate" >= "issueDate"
  AND ("kind" <> 'PROVISIONAL' OR ("totalCents" = "budgetCents" + "worksFundCents" AND "totalCents" >= 0))
  AND (("kind" = 'PROVISIONAL') = ("periodIndex" IS NOT NULL AND "periodIndex" >= 1))
  AND ("kind" <> 'REGULARISATION' OR "periodIndex" IS NULL OR "periodIndex" = 0)
  AND ("kind" = 'EXCEPTIONAL' OR "budgetId" IS NOT NULL)
);
ALTER TABLE "copro_call_items" ADD CONSTRAINT "copro_call_items_check" CHECK (("amountCents" = "budgetCents" + "worksFundCents") OR ("budgetCents" = 0 AND "worksFundCents" = 0));

ALTER TABLE "copro_payments" ADD CONSTRAINT "copro_payments_check" CHECK (
  "amountCents" BETWEEN 1 AND 100000000000
  AND (("cancelledAt" IS NULL) = ("cancelReason" IS NULL))
  AND ("cancelReason" IS NULL OR char_length(btrim("cancelReason")) BETWEEN 1 AND 500)
);
ALTER TABLE "copro_reminders" ADD CONSTRAINT "copro_reminders_check" CHECK ("level" BETWEEN 1 AND 5 AND "amountDueCents" > 0);
ALTER TABLE "copro_invoices" ADD CONSTRAINT "copro_invoices_check" CHECK (
  "amountCents" BETWEEN 1 AND 100000000000 AND char_length(btrim("supplier")) BETWEEN 1 AND 160 AND (("paidOn" IS NULL) = ("paidMethod" IS NULL))
);
ALTER TABLE "copro_tickets" ADD CONSTRAINT "copro_tickets_check" CHECK (
  char_length(btrim("title")) BETWEEN 3 AND 160 AND char_length("description") <= 4000 AND (("status" = 'RESOLVED') = ("resolvedAt" IS NOT NULL))
);
ALTER TABLE "copro_assemblies" ADD CONSTRAINT "copro_assemblies_check" CHECK (
  char_length(btrim("title")) BETWEEN 3 AND 160
  AND "quorumBps" BETWEEN 0 AND 10000
  AND ("voteOpensAt" IS NULL OR "voteClosesAt" IS NULL OR "voteClosesAt" > "voteOpensAt")
  AND ("status" NOT IN ('CONVENED', 'CLOSED') OR ("convenedAt" IS NOT NULL AND "voteOpensAt" IS NOT NULL AND "voteClosesAt" IS NOT NULL))
  AND (("status" = 'CLOSED') = ("closedAt" IS NOT NULL))
);
ALTER TABLE "copro_resolutions" ADD CONSTRAINT "copro_resolutions_check" CHECK (
  char_length(btrim("title")) BETWEEN 3 AND 300
  AND ("thresholdBps" IS NULL OR "thresholdBps" BETWEEN 1 AND 10000)
  AND ("headcountBps" IS NULL OR "headcountBps" BETWEEN 1 AND 10000)
  AND ("majority" NOT IN ('ABSOLUTE', 'QUALIFIED', 'DOUBLE') OR "thresholdBps" IS NOT NULL)
  AND ("majority" <> 'DOUBLE' OR "headcountBps" IS NOT NULL)
);
ALTER TABLE "copro_votes" ADD CONSTRAINT "copro_votes_weight_check" CHECK ("weight" > 0);
ALTER TABLE "copro_files" ADD CONSTRAINT "copro_files_check" CHECK ("sizeBytes" > 0 AND char_length(btrim("title")) BETWEEN 1 AND 160);

-- Rows that name a lot, an owner, a key or a resolution name those of the same copropriété and organization.
CREATE FUNCTION "copro_links_check"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  copro TEXT;
BEGIN
  IF TG_TABLE_NAME = 'copro_ownerships' THEN
    SELECT l."coproprieteId" INTO copro FROM "copro_lots" l WHERE l."id" = NEW."lotId" AND l."organizationId" = NEW."organizationId";
    PERFORM 1 FROM "copro_owners" o WHERE o."id" = NEW."ownerId" AND o."coproprieteId" = copro;
  ELSIF TG_TABLE_NAME = 'copro_tantiemes' THEN
    SELECT k."coproprieteId" INTO copro FROM "copro_keys" k WHERE k."id" = NEW."keyId" AND k."organizationId" = NEW."organizationId";
    PERFORM 1 FROM "copro_lots" l WHERE l."id" = NEW."lotId" AND l."coproprieteId" = copro;
  ELSIF TG_TABLE_NAME = 'copro_budget_lines' THEN
    SELECT b."coproprieteId" INTO copro FROM "copro_budgets" b WHERE b."id" = NEW."budgetId" AND b."organizationId" = NEW."organizationId";
    PERFORM 1 FROM "copro_keys" k WHERE k."id" = NEW."keyId" AND k."coproprieteId" = copro;
  ELSIF TG_TABLE_NAME = 'copro_call_items' THEN
    SELECT c."coproprieteId" INTO copro FROM "copro_calls" c WHERE c."id" = NEW."callId" AND c."organizationId" = NEW."organizationId";
    PERFORM 1 FROM "copro_lots" l JOIN "copro_owners" o ON o."coproprieteId" = l."coproprieteId"
      WHERE l."id" = NEW."lotId" AND o."id" = NEW."ownerId" AND l."coproprieteId" = copro;
  ELSIF TG_TABLE_NAME = 'copro_votes' THEN
    SELECT a."coproprieteId" INTO copro FROM "copro_resolutions" r JOIN "copro_assemblies" a ON a."id" = r."assemblyId"
      WHERE r."id" = NEW."resolutionId" AND a."organizationId" = NEW."organizationId";
    PERFORM 1 FROM "copro_lots" l JOIN "copro_owners" o ON o."coproprieteId" = l."coproprieteId"
      WHERE l."id" = NEW."lotId" AND o."id" = NEW."ownerId" AND l."coproprieteId" = copro AND copro = NEW."coproprieteId";
  ELSIF TG_TABLE_NAME = 'copro_resolutions' THEN
    SELECT a."coproprieteId" INTO copro FROM "copro_assemblies" a WHERE a."id" = NEW."assemblyId" AND a."organizationId" = NEW."organizationId";
    PERFORM 1 FROM "copro_keys" k WHERE k."id" = NEW."keyId" AND k."coproprieteId" = copro;
  ELSIF TG_TABLE_NAME = 'copro_invoices' THEN
    IF NEW."budgetLineId" IS NULL THEN
      RETURN NEW;
    END IF;
    PERFORM 1 FROM "copro_budget_lines" bl JOIN "copro_budgets" b ON b."id" = bl."budgetId"
      WHERE bl."id" = NEW."budgetLineId" AND b."coproprieteId" = NEW."coproprieteId";
  ELSIF TG_TABLE_NAME = 'copro_payments' OR TG_TABLE_NAME = 'copro_reminders' THEN
    PERFORM 1 FROM "copro_owners" o WHERE o."id" = NEW."ownerId" AND o."coproprieteId" = NEW."coproprieteId" AND o."organizationId" = NEW."organizationId";
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION '%: rows of another copropriété or organization', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "copro_ownerships_links_check" BEFORE INSERT OR UPDATE ON "copro_ownerships" FOR EACH ROW EXECUTE FUNCTION "copro_links_check"();
CREATE TRIGGER "copro_tantiemes_links_check" BEFORE INSERT OR UPDATE ON "copro_tantiemes" FOR EACH ROW EXECUTE FUNCTION "copro_links_check"();
CREATE TRIGGER "copro_budget_lines_links_check" BEFORE INSERT OR UPDATE ON "copro_budget_lines" FOR EACH ROW EXECUTE FUNCTION "copro_links_check"();
CREATE TRIGGER "copro_call_items_links_check" BEFORE INSERT OR UPDATE ON "copro_call_items" FOR EACH ROW EXECUTE FUNCTION "copro_links_check"();
CREATE TRIGGER "copro_votes_links_check" BEFORE INSERT ON "copro_votes" FOR EACH ROW EXECUTE FUNCTION "copro_links_check"();
CREATE TRIGGER "copro_resolutions_links_check" BEFORE INSERT OR UPDATE ON "copro_resolutions" FOR EACH ROW EXECUTE FUNCTION "copro_links_check"();
CREATE TRIGGER "copro_invoices_links_check" BEFORE INSERT OR UPDATE ON "copro_invoices" FOR EACH ROW EXECUTE FUNCTION "copro_links_check"();
CREATE TRIGGER "copro_payments_links_check" BEFORE INSERT OR UPDATE ON "copro_payments" FOR EACH ROW EXECUTE FUNCTION "copro_links_check"();
CREATE TRIGGER "copro_reminders_links_check" BEFORE INSERT OR UPDATE ON "copro_reminders" FOR EACH ROW EXECUTE FUNCTION "copro_links_check"();

-- A vote is cast once and never changed: no UPDATE; no DELETE except the cascade of its copropriété's own deletion
-- (the copropriété row is already gone) and the demo reset of prisma/seed.ts (sigma.ledger_reset, its transaction only).
CREATE FUNCTION "copro_votes_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_setting('sigma.ledger_reset', true) = 'on' THEN
      RETURN OLD;
    END IF;
    IF pg_trigger_depth() > 1 AND NOT EXISTS (SELECT 1 FROM "coproprietes" WHERE "id" = OLD."coproprieteId") THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'copro_votes_immutable: a vote is cast once and never changed (% refused)', TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END
$$;
CREATE TRIGGER "copro_votes_immutable" BEFORE UPDATE OR DELETE ON "copro_votes"
  FOR EACH ROW EXECUTE FUNCTION "copro_votes_immutable"();

-- A vote is cast only while its assembly is convened and its window open (the application checks it too).
CREATE FUNCTION "copro_votes_window_check"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "copro_resolutions" r JOIN "copro_assemblies" a ON a."id" = r."assemblyId"
    WHERE r."id" = NEW."resolutionId" AND a."status" = 'CONVENED' AND NEW."castAt" >= a."voteOpensAt" AND NEW."castAt" < a."voteClosesAt";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'copro_votes_window_check: the vote is closed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "copro_votes_window_check" BEFORE INSERT ON "copro_votes" FOR EACH ROW EXECUTE FUNCTION "copro_votes_window_check"();

-- A common-area ticket is assigned to an ADMIN or AGENT of its organization.
CREATE FUNCTION "copro_tickets_assignee_check"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."assigneeId" IS NOT NULL AND (TG_OP = 'INSERT' OR NEW."assigneeId" IS DISTINCT FROM OLD."assigneeId") THEN
    PERFORM 1 FROM "users" WHERE "id" = NEW."assigneeId" AND "organizationId" = NEW."organizationId" AND "role" IN ('ADMIN', 'AGENT') FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'copro_tickets_assignee_check: a ticket is assigned to an ADMIN or AGENT of its organization' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "copro_tickets_assignee_check" BEFORE INSERT OR UPDATE OF "assigneeId" ON "copro_tickets"
FOR EACH ROW EXECUTE FUNCTION "copro_tickets_assignee_check"();
