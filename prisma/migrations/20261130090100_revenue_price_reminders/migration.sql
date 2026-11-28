-- Lot 12: the revenue prices of a home's nights are reported to the platforms too (subject « revenue:<listing id> »).
ALTER TABLE "price_reminders" DROP CONSTRAINT "price_reminders_check";
ALTER TABLE "price_reminders" ADD CONSTRAINT "price_reminders_check" CHECK (
  "source" NOT IN ('DIRECT', 'OWNER')
  AND "subjectKey" ~ '^(rule|listing|revenue):[A-Za-z0-9_-]{1,64}$'
  AND btrim("subjectLabel") <> '' AND char_length("subjectLabel") <= 120
  AND jsonb_typeof("changes") = 'array'
  AND ("periodStart" IS NULL) = ("periodEnd" IS NULL)
  AND ("periodStart" IS NULL OR "periodEnd" >= "periodStart")
  AND ("doneById" IS NULL OR "doneAt" IS NOT NULL)
);
