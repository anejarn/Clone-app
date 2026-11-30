import { describe, expect, it } from "vitest";
import { adjustedTimes } from "@/lib/upsell/apply";
import { parseUpsellSettingsForm } from "@/lib/upsell/form";
import { offerUrl, proposalBlock, proposalPriceText } from "@/lib/upsell/message";
import { currentMoments, momentWindow, OFFER_SLUG, triggerOfSlug, UPSELL_TRIGGERS } from "@/lib/upsell/moments";
import { upsellStats, type OfferRow } from "@/lib/upsell/stats";

/** « Ventes au bon moment » (Lot 9b): conversion and money (integer centimes, basis points), links, moments, settings. */

const TZ = "Africa/Casablanca";
/** formatMad's space before the unit (no-break). */
const S = "\u00a0";
const day = (s: string) => new Date(`${s}T00:00:00Z`);

describe("conversion and money", () => {
  const offers: OfferRow[] = [
    // Sent with the confirmation, a transfer asked and confirmed (250 MAD, margin 70 MAD).
    { trigger: "BOOKING_CONFIRMED", sent: true, requests: [{ status: "CONFIRMED", via: "MESSAGE", saleTotalCents: 25_000, marginCents: 7_000 }] },
    // Sent, nothing asked.
    { trigger: "BOOKING_CONFIRMED", sent: true, requests: [] },
    { trigger: "BOOKING_CONFIRMED", sent: true, requests: [] },
    // Sent at arrival: two requests, one done (2 × 450 + 2 × 120 MAD), one cancelled (brings nothing).
    {
      trigger: "ARRIVAL_DAY",
      sent: true,
      requests: [
        { status: "DONE", via: "MESSAGE", saleTotalCents: 114_000, marginCents: 26_000 },
        { status: "CANCELLED", via: "GUIDE", saleTotalCents: 65_000, marginCents: 15_000 },
      ],
    },
    // A quote not priced yet: asked (counts for the conversion), 0 until priced.
    { trigger: "MID_STAY", sent: true, requests: [{ status: "CONFIRMED", via: "MESSAGE", saleTotalCents: null, marginCents: null }] },
    // Only shown in the guide (no message): apart.
    { trigger: "BEFORE_ARRIVAL_1D", sent: false, requests: [{ status: "CONFIRMED", via: "GUIDE", saleTotalCents: 30_000, marginCents: 30_000 }] },
  ];

  it("counts sent → asked per moment and in total, revenue and margin of the confirmed or done ones", () => {
    const s = upsellStats(offers);
    expect(s.total).toEqual({ sent: 5, converted: 3, conversionBps: 6_000, requests: 4, confirmed: 3, saleCents: 139_000, marginCents: 33_000 });
    expect(s.byMoment.find((m) => m.trigger === "BOOKING_CONFIRMED")).toEqual({ trigger: "BOOKING_CONFIRMED", sent: 3, converted: 1, conversionBps: 3_333, requests: 1, confirmed: 1, saleCents: 25_000, marginCents: 7_000 });
    expect(s.byMoment.find((m) => m.trigger === "ARRIVAL_DAY")).toMatchObject({ sent: 1, converted: 1, conversionBps: 10_000, requests: 2, confirmed: 1, saleCents: 114_000, marginCents: 26_000 });
    // Nothing sent: no rate, not 0 %.
    expect(s.byMoment.find((m) => m.trigger === "BEFORE_ARRIVAL_3D")).toMatchObject({ sent: 0, conversionBps: null });
    expect(s.guideOnly).toEqual({ requests: 1, confirmed: 1, saleCents: 30_000, marginCents: 30_000 });
    expect(s.byMoment.map((m) => m.trigger)).toEqual([...UPSELL_TRIGGERS]);
  });

  it("rounds the rate half away from zero to the basis point (2 of 3 = 66,67 %)", () => {
    const s = upsellStats([0, 1, 2].map((i) => ({ trigger: "ARRIVAL_DAY" as const, sent: true, requests: i < 2 ? [{ status: "NEW" as const, via: "MESSAGE" as const, saleTotalCents: 100, marginCents: 1 }] : [] })));
    expect(s.total.conversionBps).toBe(6_667);
    // Not confirmed yet: no revenue.
    expect(s.total).toMatchObject({ requests: 2, confirmed: 0, saleCents: 0, marginCents: 0 });
    expect(upsellStats([]).total).toMatchObject({ sent: 0, conversionBps: null, saleCents: 0 });
  });
});

describe("the proposal in the message", () => {
  const services = [
    { id: "svc_t", title: "Transfert aéroport", pricingModel: "PER_TRIP" as const, unitPriceCents: 25_000 },
    { id: "svc_e", title: "Early check-in", pricingModel: "PER_UNIT" as const, unitPriceCents: 30_050, adjustment: { kind: "EARLY_CHECKIN" as const, localMinutes: 13 * 60 } },
    { id: "svc_q", title: "Courses", pricingModel: "ON_QUOTE" as const, unitPriceCents: null },
  ];

  it("links to the guide's services with the service preselected and the moment", () => {
    expect(offerUrl("https://sigma.ma/", "T".repeat(43), "es", "BOOKING_CONFIRMED", "svc_t")).toBe(`https://sigma.ma/guide/${"T".repeat(43)}?lang=es&service=svc_t&offre=reservation#services`);
    expect(offerUrl("https://sigma.ma", "T".repeat(43), null, "ARRIVAL_DAY", "svc_t")).toBe(`https://sigma.ma/guide/${"T".repeat(43)}?service=svc_t&offre=arrivee#services`);
  });

  it("prices in the guest's language, to the centime, with the new time of an adjustment", () => {
    expect(proposalPriceText(services[0], "fr")).toBe(`250${S}MAD le trajet`);
    expect(proposalPriceText(services[1], "en")).toBe(`Arrival from 13:00 · MAD${S}300.50 each`);
    expect(proposalPriceText(services[2], "es")).toBe("Precio a presupuestar");
    const text = proposalBlock(services, { locale: "fr", origin: "https://sigma.ma", token: "T".repeat(43), trigger: "BEFORE_ARRIVAL_1D" });
    expect(text.split("\n")[0]).toBe("Pour profiter pleinement de votre séjour, la conciergerie vous propose :");
    expect(text).toContain(`• Transfert aéroport — 250${S}MAD le trajet\n  https://sigma.ma/guide/`);
    expect(text).toContain("&offre=j-1#services");
    expect(proposalBlock([], { locale: "fr", origin: "x", token: "t", trigger: "ARRIVAL_DAY" })).toBe("");
  });
});

describe("moments", () => {
  const stay = { checkIn: day("2026-01-28"), checkOut: day("2026-02-02"), bookedAt: new Date("2026-01-10T10:00:00Z"), checkInMinutes: 900, checkOutMinutes: 660, timeZone: TZ };

  it("slugs round-trip; the day after the departure has none", () => {
    for (const t of UPSELL_TRIGGERS) expect(triggerOfSlug(OFFER_SLUG[t])).toBe(t);
    expect(triggerOfSlug("apres")).toBeNull();
    expect(triggerOfSlug(undefined)).toBeNull();
  });

  it("a moment shows from its time until the arrival (before) or the departure (during)", () => {
    expect(momentWindow("BEFORE_ARRIVAL_1D", stay)).toEqual({ opensAt: new Date("2026-01-27T09:00:00Z"), closesAt: new Date("2026-01-28T14:00:00Z") });
    expect(momentWindow("ARRIVAL_DAY", stay)).toEqual({ opensAt: new Date("2026-01-28T08:00:00Z"), closesAt: new Date("2026-02-02T10:00:00Z") });
    expect(momentWindow("MID_STAY", { ...stay, checkOut: day("2026-01-30") })).toBeNull();
    const all = UPSELL_TRIGGERS.map((trigger) => ({ trigger, sendAtMinutes: null }));
    // The eve of the arrival: J-1, J-3 and the booking's moments, latest first.
    expect(currentMoments(all, stay, new Date("2026-01-27T12:00:00Z"))).toEqual(["BEFORE_ARRIVAL_1D", "BEFORE_ARRIVAL_3D", "BOOKING_CONFIRMED"]);
    // During the stay: the arrival's (and the middle once it has come).
    expect(currentMoments(all, stay, new Date("2026-01-29T12:00:00Z"))).toEqual(["ARRIVAL_DAY"]);
    expect(currentMoments(all, stay, new Date("2026-02-02T10:00:00Z"))).toEqual([]);
  });

  it("a confirmed adjustment moves the stay's times", () => {
    const base = { checkInMinutes: 900, checkOutMinutes: 660 };
    expect(adjustedTimes(base, [{ stayAdjustment: "EARLY_CHECKIN", startMinutes: 780 }, { stayAdjustment: "LATE_CHECKOUT", startMinutes: 840 }, { stayAdjustment: null, startMinutes: 60 }])).toEqual({ checkInMinutes: 780, checkOutMinutes: 840 });
    expect(adjustedTimes(base, [])).toEqual(base);
  });
});

describe("settings form", () => {
  const form = (values: Record<string, string | string[]>) => ({
    get: (n: string) => (typeof values[n] === "string" ? (values[n] as string) : ""),
    getAll: (n: string) => (Array.isArray(values[n]) ? (values[n] as string[]) : typeof values[n] === "string" ? [values[n] as string] : []),
  });

  it("reads each moment, refuses one on without a service and a bad preparation time", () => {
    const f = form({ on_BOOKING_CONFIRMED: "on", svc_BOOKING_CONFIRMED: ["svc_a", "svc_a", "svc_b"], svc_ARRIVAL_DAY: "svc_c", prepMinutes: "120" });
    const r = parseUpsellSettingsForm(f.get, f.getAll);
    expect(r.ok && r.input.moments.find((m) => m.trigger === "BOOKING_CONFIRMED")).toEqual({ trigger: "BOOKING_CONFIRMED", enabled: true, serviceIds: ["svc_a", "svc_b"] });
    expect(r.ok && r.input.moments.find((m) => m.trigger === "ARRIVAL_DAY")).toEqual({ trigger: "ARRIVAL_DAY", enabled: false, serviceIds: ["svc_c"] });
    expect(r.ok && r.input.prepMinutes).toBe(120);
    const bad = form({ on_ARRIVAL_DAY: "on", prepMinutes: "10", svc_MID_STAY: "bad id!" });
    const b = parseUpsellSettingsForm(bad.get, bad.getAll);
    expect(b).toMatchObject({ ok: false, fieldErrors: { svc_ARRIVAL_DAY: expect.any(String), prepMinutes: expect.any(String), svc_MID_STAY: expect.any(String) } });
  });
});
