-- ---------- V2-4 / V2-3 — rules (hand-written) ----------
-- Separate from 20261209090000_dynamic_pricing_direct_site, which added the RevenueChangeOrigin values MANUAL and
-- IMPORT (usable once committed). Amounts are centimes of dirham, percentages basis points.

-- The price journal: what each target carries. A NIGHT change names its home and night and the live prices; a LISTING
-- change its home and the before / after values; a RULE change its rule and at least one snapshot (created: no before,
-- deleted: no after).
ALTER TABLE "revenue_price_changes" ADD CONSTRAINT "revenue_price_changes_target_check" CHECK (
  (
    "target" = 'NIGHT' AND "listingId" IS NOT NULL AND "night" IS NOT NULL
    AND "liveBeforeCents" IS NOT NULL AND "liveAfterCents" IS NOT NULL AND "ruleId" IS NULL
  ) OR (
    "target" = 'LISTING' AND "listingId" IS NOT NULL AND "night" IS NULL AND "ruleId" IS NULL
    AND "beforeData" IS NOT NULL AND "afterData" IS NOT NULL
  ) OR (
    "target" = 'RULE' AND "ruleId" IS NOT NULL AND "listingId" IS NULL AND "night" IS NULL
    AND ("beforeData" IS NOT NULL OR "afterData" IS NOT NULL)
  )
);
ALTER TABLE "revenue_price_changes" ADD CONSTRAINT "revenue_price_changes_reason_check" CHECK (
  char_length("reason") <= 1000 AND ("source" IS NULL OR char_length("source") BETWEEN 1 AND 80)
);

-- The market signal's parameters (lib/market/signal.ts bounds).
ALTER TABLE "revenue_settings" ADD CONSTRAINT "revenue_settings_market_check" CHECK (
  "marketWeightBps" BETWEEN 0 AND 10000 AND "marketMinSamples" BETWEEN 1 AND 1000 AND "marketWindowDays" BETWEEN 0 AND 30
);

-- The external pricing tool's name.
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_pricing_tool_check" CHECK (char_length("pricingToolName") <= 80);

-- A market observation (lib/market/csv.ts bounds).
ALTER TABLE "market_observations" ADD CONSTRAINT "market_observations_check" CHECK (
  "bedrooms" BETWEEN 0 AND 50
  AND "priceCents" BETWEEN 100 AND 100000000
  AND char_length("neighbourhood") BETWEEN 1 AND 80
  AND char_length("ref") BETWEEN 1 AND 200
  AND char_length("source") BETWEEN 1 AND 80
);

-- A neighbourhood page's texts: an object by language.
ALTER TABLE "neighbourhood_pages" ADD CONSTRAINT "neighbourhood_pages_texts_check" CHECK (jsonb_typeof("texts") = 'object');

-- A promo code: upper-case code; a percentage (1 – 100 %) or a fixed amount (1 MAD – 1 000 000 MAD), never both;
-- dates in order; at least one night; at least one use.
ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_check" CHECK (
  "code" ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'
  AND (
    ("kind" = 'PERCENT' AND "percentBps" BETWEEN 1 AND 10000 AND "amountCents" IS NULL)
    OR ("kind" = 'FIXED' AND "amountCents" BETWEEN 100 AND 100000000 AND "percentBps" IS NULL)
  )
  AND ("validFrom" IS NULL OR "validUntil" IS NULL OR "validFrom" <= "validUntil")
  AND "minNights" BETWEEN 1 AND 365
  AND ("maxUses" IS NULL OR "maxUses" BETWEEN 1 AND 1000000)
  AND char_length("note") <= 500
);

ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_check" CHECK ("discountCents" >= 0);

-- Only a direct booking has a discount, never negative.
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_discount_check" CHECK (
  "discountCents" IS NULL OR ("discountCents" >= 0 AND "source" = 'DIRECT')
);
