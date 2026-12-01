import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";
import type { Role } from "@/lib/generated/prisma/enums";

/**
 * V2-4, prix dynamique avancé, through the real server actions, functions and route: the price journal (manual night
 * prices, base price of a home, seasons and events, with reason and author) and its undo (refused when a later change
 * touched the same nights / home / rule), market data (CSV import, statistics, its weight moving the suggestions within
 * floor and ceiling), the external pricing tool (token, POST /api/pricing-import/<token>: authentication, validation,
 * journal, Sigma's automation skipping its homes) — the refusals by role and the isolation between organizations,
 * also by row-level security alone.
 *
 * Two organizations created here; their rows are removed at the end. Dates relative to today in Marrakech.
 */
const ctx = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => ctx.headers,
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), updateTag: vi.fn(), refresh: vi.fn() }));

const revenueActions = await import("@/app/admin/revenus/actions");
const actions = await import("@/app/admin/revenus/dynamic-actions");
const listingActions = await import("@/app/admin/biens/actions");
const { POST: importPost } = await import("@/app/api/pricing-import/[token]/route");
const { db } = await import("@/lib/server/db");
const { runInOrganization, runWithoutScope, setDefaultScope } = await import("@/lib/server/db-scope");
const { journalBatches } = await import("@/lib/server/revenue/journal");
const { planRevenue } = await import("@/lib/server/revenue/plan");
const { runAutoPricing } = await import("@/lib/server/revenue/apply");
const { toolOverview, toolLimits } = await import("@/lib/server/revenue/tool");
const { marketOverview } = await import("@/lib/server/market");
const { createPriceRule, updatePriceRule, deletePriceRule } = await import("@/lib/server/admin/prices");
const { pricingRules } = await import("@/lib/server/pricing");
const { nightPrice, isoNight, addNights } = await import("@/lib/pricing");
const { staffToday } = await import("@/lib/server/admin/bookings");
const { signedInMember } = await import("./staff");

type Authorized = import("@/lib/server/authz").Authorized;

const TAG = `DP${Date.now()}`;
const ORIGIN = "http://localhost:3100";
const today = isoNight(staffToday());
const D = (n: number) => addNights(today, n);
const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const DENIED = /Connectez-vous|Accès refusé|double authentification/;

let org: string;
let otherOrg: string;
let admin: { headers: Headers; actor: Authorized };
let otherAdmin: { headers: Headers; actor: Authorized };
let home: string;
let home2: string;
let otherHome: string;
let owner: string;
let place: string;
const refused = new Map<string, Headers>();

const as = (h: Headers) => {
  ctx.headers = h;
};
function form(values: Record<string, string | string[] | Blob> = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x as string | Blob);
  return f;
}
async function member(role: Role, organizationId: string, twoFactor = true) {
  const { user, headers } = await signedInMember({ role, organizationId, twoFactor, name: `${role} ${TAG}` });
  return { headers, actor: { user: { id: user.id, name: user.name, email: user.email, role, twoFactorEnabled: twoFactor }, organizationId } as Authorized };
}
async function makeHome(organizationId: string, ownerId: string, title: string, bedrooms = 2) {
  const l = await db.listing.create({
    data: { title: `${title} ${TAG}`, description: "x", organizationId, placeId: place, ownerId, address: `Rue ${TAG}`, lat: 31.63, lng: -8.01, maxGuests: 4, bedrooms, minNights: 2, priceCents: 100_000, cleaningFeeCents: 20_000, commissionBps: 2000 },
  });
  return l.id;
}
const livePrice = async (organizationId: string, listingId: string, night: string) => {
  const l = await db.listing.findUniqueOrThrow({ where: { id: listingId }, select: { id: true, priceCents: true, cleaningFeeCents: true, minNights: true } });
  const rules = await pricingRules(organizationId, { from: asDate(night), to: asDate(addNights(night, 1)), listingId });
  return nightPrice(l, rules, night).priceCents;
};
const latestBatch = async (organizationId: string, where: object = {}) => (await db.revenuePriceChange.findFirstOrThrow({ where: { organizationId, ...where }, orderBy: { createdAt: "desc" } })).batchId;
const manual = (from: string, to: string, price: string, reason = "Salon du tourisme", extra: Record<string, string> = {}) => form({ from, to, price, reason, ...extra });

const importReq = (token: string, body: unknown) =>
  importPost(new Request(`${ORIGIN}/api/pricing-import/${token}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" } }), { params: Promise.resolve({ token }) });

beforeAll(async () => {
  org = (await db.organization.create({ data: { name: `Prix ${TAG}`, slug: `dp-${TAG.toLowerCase()}` } })).id;
  otherOrg = (await db.organization.create({ data: { name: `Autre ${TAG}`, slug: `dp-other-${TAG.toLowerCase()}` } })).id;
  place = (await db.place.findFirstOrThrow({ where: { slug: "gueliz" } })).id;
  admin = await member("ADMIN", org);
  otherAdmin = await member("ADMIN", otherOrg);
  owner = (await db.user.create({ data: { name: `Propriétaire ${TAG}`, email: `owner-${TAG}@test.sigma.test`, role: "OWNER", organizationId: org } })).id;
  const otherOwner = (await db.user.create({ data: { name: `Propriétaire 2 ${TAG}`, email: `owner2-${TAG}@test.sigma.test`, role: "OWNER", organizationId: otherOrg } })).id;
  home = await makeHome(org, owner, "Appartement Guéliz");
  home2 = await makeHome(org, owner, "Studio Guéliz", 1);
  otherHome = await makeHome(otherOrg, otherOwner, "Autre appartement");
  refused.set("anonymous", new Headers());
  refused.set("agent", (await member("AGENT", org)).headers);
  refused.set("owner", (await member("OWNER", org, false)).headers);
  refused.set("admin without 2FA", (await member("ADMIN", org, false)).headers);
  toolLimits.reset();
});

beforeEach(() => as(admin.headers));

afterAll(async () => {
  const orgs = { organizationId: { in: [org, otherOrg] } };
  await db.$transaction([
    db.revenuePriceChange.deleteMany({ where: orgs }),
    db.revenueNightPrice.deleteMany({ where: orgs }),
    db.revenueSuggestion.deleteMany({ where: orgs }),
    db.revenueListing.deleteMany({ where: orgs }),
    db.revenueSettings.deleteMany({ where: orgs }),
    db.marketObservation.deleteMany({ where: orgs }),
    db.priceReminder.deleteMany({ where: orgs }),
    db.priceRule.deleteMany({ where: orgs }),
    db.booking.deleteMany({ where: orgs }),
    db.listing.deleteMany({ where: orgs }),
  ]);
});

describe("who may do what", () => {
  it("refuses everyone but an associé with double authentification", async () => {
    for (const [who, h] of refused) {
      as(h);
      expect((await actions.setManualPricesAction(home, {}, manual(D(5), D(6), "1500"))).error, who).toMatch(DENIED);
      expect((await actions.saveMarketSettingsAction({}, form({ weight: "50", minSamples: "3", windowDays: "3" }))).error, who).toMatch(DENIED);
      expect((await actions.importMarketCsvAction({}, form({ file: new Blob(["quartier;chambres;date;prix;occupe\ngueliz;2;2030-01-01;100;1"]) }))).error, who).toMatch(DENIED);
      expect((await actions.clearMarketAction({})).error, who).toMatch(DENIED);
      expect((await actions.fetchMarketAction({})).error, who).toMatch(DENIED);
      expect((await actions.saveToolNameAction({}, form({ name: "X" }))).error, who).toMatch(DENIED);
      expect((await actions.issueToolTokenAction({})).error, who).toMatch(DENIED);
      expect((await actions.revokeToolTokenAction({})).error, who).toMatch(DENIED);
      expect((await actions.setExternalPricingAction(home, true, {})).error, who).toMatch(DENIED);
      expect((await revenueActions.undoBatchAction("00000000-0000-0000-0000-000000000000", {})).error, who).toMatch(DENIED);
    }
    expect(await db.revenuePriceChange.count({ where: { organizationId: org } })).toBe(0);
    expect(await db.organization.count({ where: { id: org, pricingToolTokenHash: { not: null } } })).toBe(0);
  });
});

describe("the price journal and its undo", () => {
  it("manual night prices: validated, journaled with the reason and the author, read by the engine", async () => {
    expect((await actions.setManualPricesAction(home, {}, manual(D(5), D(6), "1500", "")))).toMatchObject({ error: expect.stringMatching(/raison/) });
    expect((await actions.setManualPricesAction(home, {}, manual(D(-2), D(1), "1500")))).toMatchObject({ error: expect.stringMatching(/passées/) });
    expect((await actions.setManualPricesAction(home, {}, manual(D(5), D(6), "abc")))).toMatchObject({ error: expect.stringMatching(/MAD/) });
    expect((await actions.setManualPricesAction(home, {}, manual(D(5), D(7), "1500")))).toMatchObject({ message: "Prix fixé : 3 nuits modifiées." });
    expect(await livePrice(org, home, D(6))).toBe(150_000);
    const rows = await db.revenuePriceChange.findMany({ where: { organizationId: org, listingId: home }, orderBy: { night: "asc" } });
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ target: "NIGHT", origin: "MANUAL", reason: "Salon du tourisme", actorId: admin.actor.user.id, beforeCents: null, afterCents: 150_000, liveBeforeCents: 100_000, liveAfterCents: 150_000 });
    // Under revenue management: within floor and ceiling.
    expect((await revenueActions.saveRevenueHomeAction(home, {}, form({ floor: "800", ceiling: "2000", mode: "SUGGEST", cap: "10" }))).message).toBeTruthy();
    expect(await actions.setManualPricesAction(home, {}, manual(D(8), D(8), "2500"))).toMatchObject({ error: expect.stringMatching(/plancher et le prix plafond/) });
  });

  it("undo is refused while a later change touched the same nights, then works in order", async () => {
    const first = await latestBatch(org, { listingId: home, origin: "MANUAL" });
    expect((await actions.setManualPricesAction(home, {}, manual(D(7), D(9), "1800", "Événement")))).toMatchObject({ message: "Prix fixé : 3 nuits modifiées." });
    const second = await latestBatch(org, { listingId: home, origin: "MANUAL" });
    expect(second).not.toBe(first);
    const r = await revenueActions.undoBatchAction(first, {});
    expect(r.error).toMatch(/nuit du .* a été modifié depuis \(saisie à la main\) : annulez d'abord/);
    expect(await livePrice(org, home, D(5))).toBe(150_000);
    // Undo the later one, then the first: back to the base price.
    expect((await revenueActions.undoBatchAction(second, {})).message).toMatch(/annulée/);
    expect(await livePrice(org, home, D(8))).toBe(100_000);
    expect(await livePrice(org, home, D(7))).toBe(150_000);
    expect((await revenueActions.undoBatchAction(first, {})).message).toMatch(/annulée/);
    expect(await livePrice(org, home, D(7))).toBe(100_000);
    // Each undo is itself a journaled change; an undo is not undone again, a batch not twice.
    const undos = await db.revenuePriceChange.findMany({ where: { organizationId: org, origin: "UNDO" } });
    expect(undos.length).toBe(6);
    expect(new Set(undos.map((u) => u.undoOfBatchId))).toEqual(new Set([first, second]));
    expect((await revenueActions.undoBatchAction(first, {})).error).toMatch(/déjà annulée/);
    const journal = await journalBatches(org, {}, today);
    expect(journal.find((b) => b.batchId === first)).toMatchObject({ undone: true, undoable: false, origin: "MANUAL", reason: "Salon du tourisme" });
    expect(journal.filter((b) => b.origin === "UNDO").every((b) => !b.undoable && b.undoOf)).toBe(true);
  });

  it("a home's base price changed in Biens is journaled with its reason, undone, refused after a later change", async () => {
    const values = (price: string, reason: string) =>
      form({
        title: `Appartement Guéliz ${TAG}`,
        description: "x",
        propertyType: "APARTMENT",
        maxGuests: "4",
        bedrooms: "2",
        beds: "2",
        bathrooms: "1",
        placeId: place,
        address: `Rue ${TAG}`,
        city: "Marrakech",
        lat: "31,63",
        lng: "-8,01",
        houseRules: "",
        ownerId: owner,
        managementType: "MANAGED",
        commission: "20",
        licenseNumber: "",
        licenseExpiresAt: "",
        minNights: "2",
        price,
        cleaningFee: "200",
        status: "DRAFT",
        priceReason: reason,
      });
    await listingActions.updateListingAction(home2, {}, values("1100", "Nouvelle saison")).catch((e: Error) => {
      if (!/NEXT_REDIRECT/.test(e.message)) throw e;
    });
    const c = await db.revenuePriceChange.findFirstOrThrow({ where: { organizationId: org, listingId: home2, target: "LISTING" } });
    expect(c).toMatchObject({ origin: "MANUAL", reason: "Nouvelle saison", actorId: admin.actor.user.id, beforeData: { priceCents: 100_000, minNights: 2, cleaningFeeCents: 20_000 }, afterData: { priceCents: 110_000, minNights: 2, cleaningFeeCents: 20_000 } });
    await listingActions.updateListingAction(home2, {}, values("1200", "")).catch((e: Error) => {
      if (!/NEXT_REDIRECT/.test(e.message)) throw e;
    });
    expect((await revenueActions.undoBatchAction(c.batchId, {})).error).toMatch(/prix de base de ce logement a été modifié depuis/);
    const later = await latestBatch(org, { listingId: home2, target: "LISTING" });
    expect((await revenueActions.undoBatchAction(later, {})).message).toMatch(/annulée/);
    expect((await db.listing.findUniqueOrThrow({ where: { id: home2 } })).priceCents).toBe(110_000);
    expect((await revenueActions.undoBatchAction(c.batchId, {})).message).toMatch(/annulée/);
    expect((await db.listing.findUniqueOrThrow({ where: { id: home2 } })).priceCents).toBe(100_000);
  });

  it("a season of Prix: created, changed, deleted — each journaled and undone", async () => {
    const input = { kind: "SEASON" as const, name: `Printemps ${TAG}`, startDate: asDate(D(20)), endDate: asDate(D(30)), recurring: false, adjustment: { type: "PERCENT" as const, bps: 2000 }, minNights: null, priority: 10, allListings: false, listingIds: [home2] };
    const { id } = await createPriceRule(admin.actor, input, "Haute saison");
    expect(await livePrice(org, home2, D(25))).toBe(120_000);
    await updatePriceRule(admin.actor, id, { ...input, adjustment: { type: "PERCENT", bps: 3000 } }, "Plus fort");
    expect(await livePrice(org, home2, D(25))).toBe(130_000);
    const created = await db.revenuePriceChange.findFirstOrThrow({ where: { organizationId: org, ruleId: id, reason: "Haute saison" } });
    expect(created).toMatchObject({ target: "RULE", beforeData: null, origin: "MANUAL" });
    expect((await revenueActions.undoBatchAction(created.batchId, {})).error).toMatch(/règle « Printemps .* » a été modifiée depuis/);
    const updated = await latestBatch(org, { ruleId: id });
    expect((await revenueActions.undoBatchAction(updated, {})).message).toMatch(/annulée/);
    expect(await livePrice(org, home2, D(25))).toBe(120_000);
    await deletePriceRule(admin.actor, id, "Fin");
    expect(await livePrice(org, home2, D(25))).toBe(100_000);
    const deleted = await latestBatch(org, { ruleId: id, reason: "Fin" });
    expect((await revenueActions.undoBatchAction(deleted, {})).message).toMatch(/annulée/);
    expect(await db.priceRule.findUnique({ where: { id } })).toMatchObject({ name: `Printemps ${TAG}`, percentBps: 2000 });
    expect(await livePrice(org, home2, D(25))).toBe(120_000);
  });

  it("another organization can neither see nor undo the journal", async () => {
    const batch = await latestBatch(org);
    as(otherAdmin.headers);
    expect((await revenueActions.undoBatchAction(batch, {})).error).toMatch(/introuvable/);
    expect(await actions.setManualPricesAction(home, {}, manual(D(5), D(5), "1500"))).toMatchObject({ error: "Logement introuvable." });
    expect(await journalBatches(otherOrg, {}, today)).toEqual([]);
    // By row-level security alone.
    expect(await runInOrganization(otherOrg, () => db.revenuePriceChange.count({ where: { organizationId: org } }))).toBe(0);
    expect(await runWithoutScope(() => db.revenuePriceChange.count())).toBe(0);
  });
});

describe("market data", () => {
  const csv = (rows: string[]) => new Blob([["quartier;chambres;date;prix;occupe;ref", ...rows].join("\n")], { type: "text/csv" });

  it("imports a CSV file, reports the bad lines, replaces the same comparable and night", async () => {
    const rows = [5, 6, 7].flatMap((n) => [`Guéliz;2;${D(40 + n - 5)};1 400;oui;A`, `Guéliz;2;${D(40 + n - 5)};1 600;non;B`, `Guéliz;2;${D(40 + n - 5)};1 500;oui;C`]);
    const r = await actions.importMarketCsvAction({}, form({ file: csv([...rows, "Guéliz;deux;2030-01-01;1;1;Z"]) }));
    expect(r.message).toMatch(/^9 observations importées \(1 lignes ignorées\)\. Lignes ignorées : 11 \(bedrooms\)/);
    expect((await actions.importMarketCsvAction({}, form({ file: csv(rows.slice(0, 3)) }))).message).toMatch(/^3 observations importées/);
    expect(await db.marketObservation.count({ where: { organizationId: org } })).toBe(9);
    expect((await actions.importMarketCsvAction({}, form({ file: new Blob(["prix;date\n1;2"]) }))).error).toMatch(/Colonnes manquantes : quartier, chambres, occupe/);
    const o = await marketOverview(org, today);
    expect(o.rows.find((x) => x.neighbourhood === "gueliz" && x.bedrooms === 2)?.stats).toMatchObject({ samples: 9, medianCents: 150_000, occupancyBps: 6_667 });
    expect(o.provider.enabled).toBe(false);
    expect((await actions.fetchMarketAction({})).error).toMatch(/Aucun fournisseur/);
  });

  it("with a weight, moves the suggestions toward the median, within floor and ceiling; another organization's data never counts", async () => {
    // The other organization's observations (much cheaper) in the same neighbourhood must not count.
    await db.marketObservation.createMany({ data: [0, 1, 2, 3].map((i) => ({ organizationId: otherOrg, source: "csv", ref: `X${i}`, neighbourhood: "gueliz", bedrooms: 2, date: asDate(D(41)), priceCents: 10_000, occupied: false, importId: "x" })) });
    expect((await actions.saveMarketSettingsAction({}, form({ weight: "150", minSamples: "3", windowDays: "3" }))).error).toMatch(/Valeurs invalides/);
    expect((await actions.saveMarketSettingsAction({}, form({ weight: "50", minSamples: "3", windowDays: "1" }))).message).toMatch(/Poids du marché enregistré/);
    const [plan] = await planRevenue(org, today, { listingIds: [home] });
    const n41 = plan.nights.find((n) => n.night === D(41))!;
    // Reference 1 000 MAD, median 1 500 MAD, weight 50 % → 1 250 MAD (no other adjustment applies 41 days ahead
    // with an empty calendar but the low occupancy, −10 %: 900 → half way to 1 500 = 1 200).
    const codes = n41.reasons.map((r) => r.code);
    expect(codes).toContain("MARKET");
    expect(n41.suggestedCents).toBe(codes.includes("LOW_OCCUPANCY") ? 120_000 : 125_000);
    // Far from the observations: no market reason.
    expect(plan.nights.find((n) => n.night === D(60))?.reasons.map((r) => r.code) ?? []).not.toContain("MARKET");
    // Ceiling below: the ceiling wins.
    await revenueActions.saveRevenueHomeAction(home, {}, form({ floor: "800", ceiling: "1100", mode: "SUGGEST", cap: "10" }));
    const [capped] = await planRevenue(org, today, { listingIds: [home] });
    expect(capped.nights.find((n) => n.night === D(41))).toMatchObject({ suggestedCents: 110_000 });
    expect(capped.nights.find((n) => n.night === D(41))!.reasons.map((r) => r.code)).toContain("CEILING");
    // Isolation by RLS alone.
    expect(await runInOrganization(otherOrg, () => db.marketObservation.count({ where: { organizationId: org } }))).toBe(0);
    as(otherAdmin.headers);
    expect((await actions.clearMarketAction({})).message).toBe("4 observations supprimées.");
    expect(await db.marketObservation.count({ where: { organizationId: org } })).toBe(9);
  });
});

describe("the external pricing tool", () => {
  let token: string;

  it("issues the organization's address; a home must be under revenue management to be handed to it", async () => {
    expect((await actions.saveToolNameAction({}, form({ name: "  OutilPrix  " }))).message).toMatch(/enregistré/);
    expect((await actions.revokeToolTokenAction({})).error).toMatch(/Aucune adresse/);
    expect((await actions.issueToolTokenAction({})).message).toMatch(/créée/);
    const o = await toolOverview(org, ORIGIN);
    expect(o.name).toBe("OutilPrix");
    token = o.url!.split("/").pop()!;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect((await actions.setExternalPricingAction(home2, true, {})).error).toMatch(/Activez d'abord la gestion des revenus/);
    expect((await actions.setExternalPricingAction(otherHome, true, {})).error).toBe("Logement introuvable.");
    expect((await actions.setExternalPricingAction(home, true, {})).message).toMatch(/confié/);
  });

  it("authenticates by the token: unknown, malformed or revoked → 404", async () => {
    expect((await importReq("x".repeat(43), { prices: [{ listingId: home, night: D(50), priceCents: 120_000 }] })).status).toBe(404);
    expect((await importReq("short", { prices: [] })).status).toBe(404);
  });

  it("checks every line first: nothing is written when one is refused", async () => {
    const res = await importReq(token, {
      reason: "Recalcul",
      prices: [
        { listingId: home, night: D(50), priceCents: 105_000 },
        { listingId: home, night: D(51), priceCents: 50_000 },
        { listingId: home, night: D(52), priceCents: 105_000, minNights: 1 },
        { listingId: home2, night: D(50), priceCents: 105_000 },
        { listingId: otherHome, night: D(50), priceCents: 105_000 },
        { listingId: home, night: D(-1), priceCents: 105_000 },
        { listingId: home, night: D(50), priceCents: 105_000 },
        { listingId: home, night: D(53), priceCents: 120_000 },
      ],
    });
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error.lines.map((l: { index: number; code: string }) => `${l.index}:${l.code}`)).toEqual(["1:BELOW_FLOOR", "2:MIN_NIGHTS", "3:NOT_EXTERNAL", "4:NOT_FOUND", "5:PAST_NIGHT", "6:DUPLICATE", "7:ABOVE_CEILING"]);
    expect(await db.revenuePriceChange.count({ where: { organizationId: org, origin: "IMPORT" } })).toBe(0);
    expect((await importReq(token, { prices: [] })).status).toBe(400);
  });

  it("writes valid prices as the nights' revenue prices, journaled IMPORT with the tool's name; undone from the journal", async () => {
    const res = await importReq(token, { reason: "Recalcul quotidien", prices: [{ listingId: home, night: D(50), priceCents: 105_000 }, { listingId: home, night: D(51), priceCents: 107_000, minNights: 3 }] });
    expect(res.status).toBe(200);
    const r = await res.json();
    expect(r).toMatchObject({ nights: 2, changed: 2 });
    expect(await livePrice(org, home, D(51))).toBe(107_000);
    const rows = await db.revenuePriceChange.findMany({ where: { organizationId: org, batchId: r.batchId } });
    expect(rows.every((x) => x.origin === "IMPORT" && x.source === "OutilPrix" && x.actorId === null && x.reason === "Recalcul quotidien")).toBe(true);
    expect((await revenueActions.undoBatchAction(r.batchId, {})).message).toMatch(/annulée \(2 nuits\)/);
    expect(await livePrice(org, home, D(51))).toBe(100_000);
  });

  it("Sigma's suggestions and automatic mode skip the tool's homes", async () => {
    await revenueActions.saveRevenueHomeAction(home, {}, form({ floor: "800", ceiling: "1100", mode: "AUTO", cap: "10" }));
    expect(await planRevenue(org, today, { listingIds: [home] })).toEqual([]);
    const before = await db.revenuePriceChange.count({ where: { organizationId: org, origin: "AUTO" } });
    const run = await runAutoPricing(today, { organizationId: org });
    expect(run.homes).toBe(0);
    expect(await db.revenuePriceChange.count({ where: { organizationId: org, origin: "AUTO" } })).toBe(before);
    // Taken back: Sigma plans it again.
    expect((await actions.setExternalPricingAction(home, false, {})).message).toMatch(/repris/);
    expect((await planRevenue(org, today, { listingIds: [home] })).length).toBe(1);
  });

  it("one organization's token never reaches another's homes; revoked → 404; RLS hides the tool's rows", async () => {
    await actions.setExternalPricingAction(home, true, {});
    as(otherAdmin.headers);
    await actions.issueToolTokenAction({});
    const otherToken = (await toolOverview(otherOrg, ORIGIN)).url!.split("/").pop()!;
    const res = await importReq(otherToken, { prices: [{ listingId: home, night: D(55), priceCents: 105_000 }] });
    expect(res.status).toBe(422);
    expect((await res.json()).error.lines[0].code).toBe("NOT_FOUND");
    as(admin.headers);
    expect((await actions.revokeToolTokenAction({})).message).toMatch(/révoquée/);
    expect((await importReq(token, { prices: [{ listingId: home, night: D(55), priceCents: 105_000 }] })).status).toBe(404);
    expect(await runInOrganization(otherOrg, () => db.revenueListing.count({ where: { organizationId: org } }))).toBe(0);
  });

  it("under row-level security alone (the web server's default: nothing scoped), the route binds the token's organization", async () => {
    await actions.issueToolTokenAction({});
    const fresh = (await toolOverview(org, ORIGIN)).url!.split("/").pop()!;
    setDefaultScope({ kind: "none" });
    let res: Response;
    try {
      res = await workAsyncStorage.run({ route: "/api/pricing-import/[token]" } as unknown as WorkStore, () => importReq(fresh, { prices: [{ listingId: home, night: D(57), priceCents: 104_000 }] }));
    } finally {
      setDefaultScope({ kind: "system", reason: "integration test fixtures" });
    }
    expect(res.status).toBe(200);
    expect(await db.revenueNightPrice.findFirst({ where: { listingId: home, night: asDate(D(57)) } })).toMatchObject({ organizationId: org, priceCents: 104_000, origin: "IMPORT" });
  });
});
