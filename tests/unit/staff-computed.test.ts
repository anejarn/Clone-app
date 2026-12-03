import { describe, expect, it } from "vitest";
import { listingSnapshot, nightValue, ruleSnapshot, type RuleShape } from "@/lib/channels/price-reminders";
import { STAFF_COMPUTED_TAILS, STAFF_COMPUTED_TEMPLATES, staffComputedText } from "@/lib/i18n/staff/computed";
import { evaluateCompliance, type ComplianceInput } from "@/lib/quality/compliance";
import { DEFAULT_REVENUE_PARAMS, suggestNight, type NightContext, type RevenueEventInput, type RevenueParams } from "@/lib/revenue";

/**
 * Texts computed in French (price suggestion reasons, compliance details, price reminder values) in the team's
 * language (lib/i18n/staff/computed.ts): every text the pure modules can produce is translated, values kept.
 */

const FRENCH = /\b(du|de|la|le|les|au|sur|dans|entre|aucun|séjour|nuit|nuits|jusqu|prix|élevé|faible|poids|médiane)\b/i;
const ARABIC = /[؀-ۿ]/;
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

function expectTranslated(fr: string) {
  const en = staffComputedText(fr, "en");
  const ar = staffComputedText(fr, "ar");
  expect(en, fr).not.toBe(fr);
  // A name typed by the team (an event's) is not translated: left out of the check.
  expect(FRENCH.test(en.replace(/“[^”]*”/g, "")), `${fr} → ${en}`).toBe(false);
  expect(ARABIC.test(ar), `${fr} → ${ar}`).toBe(true);
  expect(/[éèàç]|\b(nuits?|séjour)\b/.test(ar.replace(/«[^»]*»/g, "")), `${fr} → ${ar}`).toBe(false);
  expect(staffComputedText(fr, "fr")).toBe(fr);
}

describe("the catalog", () => {
  it("every translation keeps the placeholders of its French template", () => {
    for (const t of [...STAFF_COMPUTED_TEMPLATES, ...STAFF_COMPUTED_TAILS]) {
      expect(placeholders(t.en), t.fr).toEqual(placeholders(t.fr));
      expect(placeholders(t.ar), t.fr).toEqual(placeholders(t.fr));
      expect(ARABIC.test(t.ar), t.fr).toBe(true);
    }
  });

  it("an unknown text, a name or a half-known text stays as typed", () => {
    expect(staffComputedText("Tarif spécial amis", "en")).toBe("Tarif spécial amis");
    expect(staffComputedText("Belle nuit", "en")).toBe("Belle nuit");
    expect(staffComputedText("Tarif spécial ; séjour minimum 2 nuits", "en")).toBe("Tarif spécial ; séjour minimum 2 nuits");
    expect(staffComputedText("1 200 MAD", "ar")).toBe("1 200 MAD");
  });
});

describe("a price suggestion's reasons", () => {
  const B = { floorCents: 50_000, ceilingCents: 300_000 };
  const P: RevenueParams = { ...DEFAULT_REVENUE_PARAMS, gapMinStay: true };
  const ctx = (over: Partial<NightContext> = {}): NightContext => ({ night: "2027-03-15", referenceCents: 100_000, leadDays: 30, occupancyBps: 6_000, gapLength: null, minNights: 3, events: [], ...over });
  const event = (over: Partial<RevenueEventInput> = {}): RevenueEventInput => ({ id: "e", name: "Marathon de Marrakech", startDate: "2027-03-01", endDate: "2027-03-31", adjustment: { type: "PERCENT", bps: 2_000 }, toVerify: false, ...over });

  it("every reason the rules can give is translated, its values kept", () => {
    const cases: [NightContext, RevenueParams, typeof B][] = [
      [ctx({ events: [event()] }), P, B],
      [ctx({ events: [event({ toVerify: true }), event({ id: "f", adjustment: { type: "PERCENT", bps: 500 } }), event({ id: "g", adjustment: { type: "FIXED", cents: 5_000 } })] }), P, B],
      [ctx({ events: [event({ adjustment: { type: "FIXED", cents: 20_000 } }), event({ id: "f", adjustment: { type: "PERCENT", bps: 500 } })] }), P, B],
      [ctx({ occupancyBps: 9_500, leadDays: 5 }), P, B],
      [ctx({ occupancyBps: 500, leadDays: 5 }), { ...P, occupancyScope: "HOME" }, B],
      [ctx({ occupancyBps: 9_500, leadDays: 0 }), { ...P, occupancyScope: "HOME" }, B],
      [ctx({ occupancyBps: 500, leadDays: 1 }), P, B],
      [ctx({ leadDays: 400 }), P, B],
      [ctx({ gapLength: 1 }), P, B],
      [ctx({ gapLength: 2 }), P, B],
      [ctx({ gapLength: 2 }), { ...P, gapAdjBps: 0 }, B],
      [ctx({ market: { medianCents: 150_000, samples: 1, occupancyBps: 8_000, weightBps: 5_000 } as never }), P, B],
      [ctx({ market: { medianCents: 60_000, samples: 4, occupancyBps: 3_333, weightBps: 2_500 } as never }), P, B],
      [ctx({ events: [event({ adjustment: { type: "PERCENT", bps: 30_000 } })] }), P, B],
      [ctx({ events: [event({ adjustment: { type: "FIXED", cents: -90_000 } })] }), P, B],
    ];
    const codes = new Set<string>();
    for (const [c, p, b] of cases) {
      for (const r of suggestNight(c, p, b).reasons) {
        codes.add(r.code);
        expectTranslated(r.label);
      }
    }
    expect([...codes].sort()).toEqual(["CEILING", "EVENT", "FAR_FUTURE", "FLOOR", "GAP", "HIGH_OCCUPANCY", "LAST_MINUTE", "LOW_OCCUPANCY", "MARKET"]);
  });

  it("an event keeps its name and its figures; the tails are translated apart", () => {
    const [r] = suggestNight(ctx({ events: [event({ toVerify: true }), event({ id: "f", adjustment: { type: "PERCENT", bps: 500 } })] }), P, B).reasons;
    expect(r.label).toBe("Événement « Marathon de Marrakech » +20 % (dates à vérifier) ; 1 autre non cumulé");
    expect(staffComputedText(r.label, "en")).toBe("Event “Marathon de Marrakech” +20 % (dates to check); 1 other not added");
  });
});

describe("a compliance check's detail", () => {
  const base: ComplianceInput = { today: "2027-03-15", license: { number: "MA-80-14-0001", expiresOn: "2028-01-01" }, stays: [], taxes: [], insurances: [{ validUntil: "2028-01-01" }] };
  it("every detail is translated, numbers and dates kept", () => {
    const inputs: ComplianceInput[] = [
      base,
      { ...base, license: { number: null, expiresOn: null }, insurances: [] },
      { ...base, license: { number: "X1", expiresOn: null }, insurances: [{ validUntil: "2026-01-01" }] },
      { ...base, license: { number: "X1", expiresOn: "2027-01-01" }, insurances: [{ validUntil: null }] },
      { ...base, license: { number: "X1", expiresOn: "2027-04-01" }, insurances: [{ validUntil: "2027-03-30" }] },
      { ...base, stays: [{ travelers: 2, declared: 2 }], taxes: [{ closed: true, amountCents: 100 }] },
      { ...base, stays: [{ travelers: 2, declared: 1 }, { travelers: 1, declared: 1 }], taxes: [{ closed: false, amountCents: 100 }] },
    ];
    const seen = new Set<string>();
    for (const input of inputs) for (const c of evaluateCompliance(input).checks) {
      seen.add(c.detail.replace(/\d+/g, "#"));
      expectTranslated(c.detail);
    }
    expect(seen.size).toBeGreaterThanOrEqual(14);
    expect(staffComputedText("Autorisation 80-14 n° MA-80-14-0001 valable jusqu'au 01/01/2028.", "en")).toBe("Law 80-14 licence no. MA-80-14-0001 valid until 01/01/2028.");
  });
});

describe("the values of a price reminder", () => {
  const rule: RuleShape = { name: "Belle nuit", kind: "EVENT", startDate: "2027-02-12", endDate: "2027-02-15", recurring: false, adjustment: { type: "PERCENT", bps: 1_000 }, minNights: 2, priority: 0 } as RuleShape;
  it("periods, adjustments, minimum stays; a rule's name is not a computed text", () => {
    const rules: RuleShape[] = [rule, { ...rule, kind: "SEASON", recurring: true, adjustment: { type: "FIXED", cents: 150_000 }, minNights: 1 } as RuleShape, { ...rule, adjustment: { type: "PERCENT", bps: 0 }, minNights: null }, { ...rule, adjustment: { type: "PERCENT", bps: -1_550 } }];
    for (const r of rules) for (const [k, v] of Object.entries(ruleSnapshot(r))) if (k !== "Nom" && v !== null) expectTranslated(v);
    expect(staffComputedText("du 12/02/2027 au 15/02/2027 (nuits incluses)", "en")).toBe("from 12/02/2027 to 15/02/2027 (nights included)");
    for (const v of Object.values(listingSnapshot({ priceCents: 120_000, minNights: 2, cleaningFeeCents: 0 }))) if (v && !/MAD$/.test(v)) expectTranslated(v);
    // An amount alone is the same in every language; with a minimum stay, only the words change.
    expect(staffComputedText(nightValue(120_000, null), "ar")).toBe(nightValue(120_000, null));
    expect(staffComputedText(nightValue(120_000, 2), "en")).toBe(`${nightValue(120_000, null)} · minimum stay 2 nights`);
  });
});
