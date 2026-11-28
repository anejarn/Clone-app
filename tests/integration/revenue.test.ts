import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/generated/prisma/enums";

/**
 * Lot 12, gestion des revenus, through the real server actions and functions: suggestions (gap night with a lowered
 * minimum stay, event, occupancy, last minute), accepted and rejected, their price read by the engine (and the search's
 * minimum stay), the « prix à reporter », undo, the automatic mode of the worker (daily cap, bounds, idempotent), the
 * monthly report — and the refusals by role and the isolation between organizations (« introuvable »).
 *
 * Everything happens in two organizations this file creates; their rows are removed at the end. Dates are relative to
 * today in Marrakech, never to a month's end.
 */
const ctx = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => ctx.headers,
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), updateTag: vi.fn(), refresh: vi.fn() }));

const actions = await import("@/app/admin/revenus/actions");
const { db } = await import("@/lib/server/db");
const { pricingRules } = await import("@/lib/server/pricing");
const { bookableBetween } = await import("@/lib/server/catalog");
const { planRevenue } = await import("@/lib/server/revenue/plan");
const { runAutoPricing } = await import("@/lib/server/revenue/apply");
const { runRevenueManagement } = await import("@/lib/server/revenue/job");
const { homeReport } = await import("@/lib/server/revenue/views");
const { DAILY_JOBS } = await import("@/lib/server/jobs/worker");
const { priceStay, isoNight, addNights } = await import("@/lib/pricing");
const { staffToday } = await import("@/lib/server/admin/bookings");
const { signedInMember } = await import("./staff");

const TAG = `R${Date.now()}`;
const today = isoNight(staffToday());
const D = (n: number) => addNights(today, n);
const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const DENIED = /Connectez-vous|Accès refusé|double authentification/;

let org: string;
let otherOrg: string;
let admin: Headers;
let otherAdmin: Headers;
let home: string;
let otherHome: string;
const refused = new Map<string, Headers>();

const as = (h: Headers) => {
  ctx.headers = h;
};
function form(values: Record<string, string | string[]> = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
}
const member = async (role: Role, organizationId: string | null, twoFactor = true) => (await signedInMember({ role, organizationId, twoFactor, name: `${role} ${TAG}` })).headers;

async function makeHome(organizationId: string) {
  const place = await db.place.findFirstOrThrow({ where: { slug: "medina" } });
  const owner = await db.user.create({ data: { name: `Propriétaire ${TAG}`, email: `owner-${TAG}-${Math.random().toString(36).slice(2, 7)}@test.sigma.test`, role: "OWNER", organizationId } });
  const l = await db.listing.create({
    data: { title: `Riad revenus ${TAG} ${Math.random().toString(36).slice(2, 6)}`, description: "x", organizationId, placeId: place.id, ownerId: owner.id, address: `Derb ${TAG}`, lat: 31.63, lng: -7.99, maxGuests: 4, minNights: 3, priceCents: 100_000, cleaningFeeCents: 0, commissionBps: 2000 },
  });
  return l.id;
}
const stay = (listingId: string, organizationId: string, from: string, to: string) =>
  db.booking.create({ data: { organizationId, listingId, source: "DIRECT", guestName: "Séjour", checkIn: asDate(from), checkOut: asDate(to), adults: 2, nightlyCents: 100_000, cleaningFeeCents: 0, serviceFeeCents: 0, totalCents: 100_000 } });
const pending = (listingId: string) => db.revenueSuggestion.findMany({ where: { listingId, status: "PENDING" }, orderBy: { night: "asc" } });
const homeForm = (over: Record<string, string> = {}) => form({ floor: "500", ceiling: "3000", mode: "SUGGEST", cap: "10", ...over });
const PARAMS = { horizonDays: "30", occupancyWindowDays: "14", occupancyHorizonDays: "60", highOccupancyBps: "80", highOccupancyAdjBps: "10", lowOccupancyBps: "40", lowOccupancyAdjBps: "-10", lastMinuteDays: "7", lastMinuteAdjBps: "-15", farFutureDays: "120", farFutureAdjBps: "10", gapMaxNights: "2", gapAdjBps: "-15", occupancyScope: "HOME", gapMinStay: "on" };

beforeAll(async () => {
  org = (await db.organization.create({ data: { name: `Revenus ${TAG}`, slug: `r-${TAG.toLowerCase()}` } })).id;
  otherOrg = (await db.organization.create({ data: { name: `Autre ${TAG}`, slug: `r-other-${TAG.toLowerCase()}` } })).id;
  admin = await member("ADMIN", org);
  otherAdmin = await member("ADMIN", otherOrg);
  home = await makeHome(org);
  otherHome = await makeHome(otherOrg);
  // Stays: D10–D12 and D13–D20 leave D12 alone (an isolated night, shorter than the 3-night minimum).
  await stay(home, org, D(10), D(12));
  await stay(home, org, D(13), D(20));
  await db.channelFeed.create({ data: { organizationId: org, listingId: home, source: "AIRBNB", exportTokenHash: createHash("sha256").update(TAG).digest("hex"), exportTokenEnc: "v1.0123abcd.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA.AAAA" } });
  refused.set("anonymous", new Headers());
  refused.set("agent", await member("AGENT", org));
  refused.set("owner", await member("OWNER", org, false));
  refused.set("admin without 2FA", await member("ADMIN", org, false));
});

beforeEach(() => as(admin));

afterAll(async () => {
  const orgs = { organizationId: { in: [org, otherOrg] } };
  await db.$transaction([
    db.revenuePriceChange.deleteMany({ where: orgs }),
    db.revenueNightPrice.deleteMany({ where: orgs }),
    db.revenueSuggestion.deleteMany({ where: orgs }),
    db.revenueEvent.deleteMany({ where: orgs }),
    db.revenueListing.deleteMany({ where: orgs }),
    db.revenueSettings.deleteMany({ where: orgs }),
    db.priceReminder.deleteMany({ where: orgs }),
    db.channelFeed.deleteMany({ where: orgs }),
    db.booking.deleteMany({ where: orgs }),
    db.listing.deleteMany({ where: orgs }),
  ]);
});

describe("who may do what", () => {
  it("refuses everyone but an associé with double authentification", async () => {
    for (const [who, h] of refused) {
      as(h);
      expect((await actions.saveRevenueHomeAction(home, {}, homeForm())).error, who).toMatch(DENIED);
      expect((await actions.refreshSuggestionsAction("", {})).error, who).toMatch(DENIED);
      expect((await actions.decideSuggestionsAction(home, {}, form({ decision: "accept-all" }))).error, who).toMatch(DENIED);
      expect((await actions.runAutoNowAction({})).error, who).toMatch(DENIED);
      expect((await actions.saveRevenueParamsAction({}, form(PARAMS))).error, who).toMatch(DENIED);
      expect((await actions.createRevenueEventAction({}, form({ name: "X", category: "OTHER", startDate: D(1), endDate: D(1), type: "PERCENT", value: "10" }))).error, who).toMatch(DENIED);
      expect((await actions.addProvisionalEventsAction({})).error, who).toMatch(DENIED);
    }
    expect(await db.revenueListing.count({ where: { listingId: home } })).toBe(0);
  });
});

describe("suggestions to validate", () => {
  it("sets the parameters, the home's bounds and an event", async () => {
    expect((await actions.saveRevenueParamsAction({}, form(PARAMS))).message).toMatch(/enregistrés/);
    expect((await actions.saveRevenueHomeAction(home, {}, homeForm({ floor: "3000", ceiling: "500" }))).error).toMatch(/plancher/);
    expect((await actions.saveRevenueHomeAction(home, {}, homeForm())).message).toMatch(/enregistrés/);
    expect((await actions.createRevenueEventAction({}, form({ name: `Festival ${TAG}`, category: "FESTIVAL", startDate: D(25), endDate: D(27), type: "PERCENT", value: "20", toVerify: "on" }))).message).toMatch(/ajouté/);
  });

  it("suggests: gap night with a lower minimum stay, event, last minute; the reasons say why", async () => {
    expect((await actions.refreshSuggestionsAction("", {})).message).toMatch(/Suggestions recalculées/);
    const rows = await pending(home);
    const at = (n: number) => rows.find((r) => isoNight(r.night) === D(n));
    // Booked nights are never suggested.
    expect(at(10)).toBeUndefined();
    expect(at(15)).toBeUndefined();
    // D12: window D5–D18 has 9 sold of 14 (64 %): only the gap, −15 %, min stay 1.
    expect(at(12)).toMatchObject({ currentCents: 100_000, suggestedCents: 85_000, currentMinNights: 3, suggestedMinNights: 1 });
    expect((at(12)!.reasons as { code: string }[]).map((r) => r.code)).toEqual(["GAP"]);
    // D26: event +20 %, window D19–D32 has 1 sold night (7 %): −10 % → +10 %.
    expect(at(26)).toMatchObject({ suggestedCents: 110_000 });
    expect((at(26)!.reasons as { code: string; label: string }[]).map((r) => r.code)).toEqual(["EVENT", "LOW_OCCUPANCY"]);
    expect((at(26)!.reasons as { label: string }[])[0].label).toContain("à vérifier");
    // Tonight: empty around (−10 %) and last minute (−15 %).
    expect(at(0)).toMatchObject({ suggestedCents: 75_000 });
    // Every suggestion within the bounds.
    expect(rows.every((r) => r.suggestedCents >= 50_000 && r.suggestedCents <= 300_000)).toBe(true);
    // Recomputing replaces them (still one per night).
    await actions.refreshSuggestionsAction(home, {});
    expect((await pending(home)).length).toBe(rows.length);
  });

  it("another organization can't see, decide or configure them", async () => {
    const ids = (await pending(home)).map((r) => r.id);
    as(otherAdmin);
    expect((await actions.decideSuggestionsAction(home, {}, form({ decision: "accept", ids }))).error).toMatch(/introuvable/);
    expect((await actions.decideSuggestionsAction(home, {}, form({ decision: "reject", ids }))).error).toMatch(/introuvable/);
    expect((await actions.decideSuggestionsAction(home, {}, form({ decision: "accept-all" }))).error).toMatch(/Aucune suggestion/);
    expect((await actions.saveRevenueHomeAction(home, {}, homeForm())).error).toMatch(/introuvable/);
    expect((await actions.removeRevenueHomeAction(home, {})).error).toMatch(/introuvable/);
    expect((await actions.refreshSuggestionsAction(home, {})).error).toMatch(/introuvable/);
    expect(await planRevenue(otherOrg, today)).toEqual([]);
    expect((await pending(home)).length).toBe(ids.length);
    // The other organization's events never touch this one.
    await actions.createRevenueEventAction({}, form({ name: `Autre ${TAG}`, category: "OTHER", startDate: D(12), endDate: D(12), type: "PERCENT", value: "200" }));
    as(admin);
    expect((await actions.saveRevenueHomeAction(otherHome, {}, homeForm())).error).toMatch(/introuvable/);
    const [plan] = await planRevenue(org, today);
    expect(plan.nights.find((n) => n.night === D(12))!.suggestedCents).toBe(85_000);
  });

  it("accepting sets the night's price for guests, lowers its minimum stay and adds a price to report", async () => {
    const gap = (await pending(home)).find((r) => isoNight(r.night) === D(12))!;
    expect((await actions.decideSuggestionsAction(home, {}, form({ decision: "accept", ids: [gap.id] }))).message).toMatch(/1 suggestion acceptée/);
    const rules = await pricingRules(org, { from: asDate(D(12)), to: asDate(D(13)), listingId: home });
    const listing = await db.listing.findUniqueOrThrow({ where: { id: home }, select: { id: true, priceCents: true, cleaningFeeCents: true, minNights: true } });
    expect(priceStay(listing, rules, D(12), D(13))).toMatchObject({ stayCents: 85_000, minNights: 1 });
    // The search shows the home for that one night.
    const where = await bookableBetween(org, asDate(D(12)), asDate(D(13)), asDate(today));
    expect(await db.listing.count({ where: { AND: [where, { id: home }] } })).toBe(1);
    // Journal and reminder.
    const change = await db.revenuePriceChange.findFirstOrThrow({ where: { listingId: home, night: asDate(D(12)) } });
    expect(change).toMatchObject({ origin: "ACCEPTED", beforeCents: null, afterCents: 85_000, liveBeforeCents: 100_000, liveAfterCents: 85_000, afterMinNights: 1 });
    const reminder = await db.priceReminder.findFirstOrThrow({ where: { listingId: home, subjectKey: `revenue:${home}`, doneAt: null } });
    expect(JSON.stringify(reminder.changes)).toContain(`Nuit du ${D(12).split("-").reverse().join("/")}`);
    expect(await db.auditLog.count({ where: { organizationId: org, action: "revenue.suggestions_accepted" } })).toBe(1);
    // Accepted: no longer pending, not suggested again.
    await actions.refreshSuggestionsAction(home, {});
    expect((await pending(home)).some((r) => isoNight(r.night) === D(12))).toBe(false);
    // The other organization can't undo it.
    as(otherAdmin);
    expect((await actions.undoBatchAction(change.batchId, {})).error).toMatch(/introuvable/);
  });

  it("rejecting keeps the price and the same suggestion isn't made again", async () => {
    const ev = (await pending(home)).find((r) => isoNight(r.night) === D(26))!;
    expect((await actions.decideSuggestionsAction(home, {}, form({ decision: "reject", ids: [ev.id] }))).message).toMatch(/refusée/);
    await actions.refreshSuggestionsAction(home, {});
    expect((await pending(home)).some((r) => isoNight(r.night) === D(26))).toBe(false);
    expect(await db.revenueNightPrice.count({ where: { listingId: home, night: asDate(D(26)) } })).toBe(0);
  });

  it("undo puts the price back, the reminder goes, and a second undo is refused", async () => {
    const change = await db.revenuePriceChange.findFirstOrThrow({ where: { listingId: home, origin: "ACCEPTED" } });
    expect((await actions.undoBatchAction(change.batchId, {})).message).toMatch(/annulée/);
    expect(await db.revenueNightPrice.count({ where: { listingId: home, night: asDate(D(12)) } })).toBe(0);
    expect(await db.priceReminder.count({ where: { listingId: home, subjectKey: `revenue:${home}`, doneAt: null } })).toBe(0);
    expect(await db.revenuePriceChange.count({ where: { listingId: home, origin: "UNDO" } })).toBe(1);
    expect((await actions.undoBatchAction(change.batchId, {})).error).toMatch(/introuvable/);
  });

  it("accepts every suggestion of the home at once", async () => {
    const n = (await pending(home)).length;
    expect((await actions.decideSuggestionsAction(home, {}, form({ decision: "accept-all" }))).message).toMatch(new RegExp(`${n} suggestion`));
    expect(await db.revenueNightPrice.count({ where: { listingId: home } })).toBe(n);
    expect((await pending(home)).length).toBe(0);
  });
});

describe("automatic mode", () => {
  it("moves prices by at most the daily cap, within the bounds, and runs once a day (idempotent)", async () => {
    // Back to the reference prices first, then automatic with a 5 % cap and a floor above part of the suggestions.
    const batch = (await db.revenuePriceChange.findFirstOrThrow({ where: { listingId: home, origin: "ACCEPTED", undoneAt: null }, orderBy: { createdAt: "desc" } })).batchId;
    await actions.undoBatchAction(batch, {});
    expect((await actions.saveRevenueHomeAction(home, {}, homeForm({ mode: "AUTO", cap: "5", floor: "900" }))).message).toMatch(/automatique/);
    expect((await pending(home)).length).toBe(0);
    const r1 = await runAutoPricing(today, { organizationId: org });
    expect(r1.homes).toBe(1);
    expect(r1.nights).toBeGreaterThan(0);
    const rows = await db.revenueNightPrice.findMany({ where: { listingId: home } });
    // From 1 000 MAD: at most ±50 MAD a day, never under the 900 MAD floor.
    expect(rows.every((r) => r.priceCents >= 95_000 && r.priceCents <= 105_000 && r.origin === "AUTO")).toBe(true);
    expect(rows.find((r) => isoNight(r.night) === D(0))!.priceCents).toBe(95_000);
    // The gap night's minimum stay is lowered at once.
    expect(rows.find((r) => isoNight(r.night) === D(12))!.minNights).toBe(1);
    const changes = await db.revenuePriceChange.count({ where: { listingId: home, origin: "AUTO" } });
    expect(changes).toBe(r1.nights);
    expect(await db.revenueSuggestion.count({ where: { listingId: home, status: "APPLIED" } })).toBe(r1.nights);
    // Same day again (by hand, by the worker's job): nothing more.
    expect(await runAutoPricing(today, { organizationId: org })).toMatchObject({ homes: 0, nights: 0, skipped: 1 });
    expect((await actions.runAutoNowAction({})).message).toMatch(/déjà tourné/);
    await runRevenueManagement(Date.now(), { organizationId: org });
    expect(await db.revenuePriceChange.count({ where: { listingId: home, origin: "AUTO" } })).toBe(changes);
    expect(DAILY_JOBS.map((j) => j.name)).toContain("revenue-management");
    // The next day, it moves on from today's prices.
    const r2 = await runAutoPricing(D(1), { organizationId: org });
    expect(r2.homes).toBe(1);
    const tomorrow = await db.revenueNightPrice.findFirstOrThrow({ where: { listingId: home, night: asDate(D(1)) } });
    expect(tomorrow.priceCents).toBe(90_300);
    expect(await db.auditLog.count({ where: { organizationId: org, action: "revenue.auto_applied", actorId: null } })).toBe(2);
  });

  it("taking the home out removes its future revenue prices", async () => {
    expect((await actions.removeRevenueHomeAction(home, {})).message).toMatch(/retiré/);
    expect(await db.revenueNightPrice.count({ where: { listingId: home, night: { gte: asDate(today) } } })).toBe(0);
    expect(await db.revenueListing.count({ where: { listingId: home } })).toBe(0);
  });
});

describe("events and report", () => {
  it("adds the provisional list once, edits and deletes an event (own organization only)", async () => {
    const r1 = await actions.addProvisionalEventsAction({});
    expect(r1.message).toMatch(/événements ajoutés/);
    expect((await actions.addProvisionalEventsAction({})).message).toMatch(/déjà là/);
    const ramadan = await db.revenueEvent.findFirstOrThrow({ where: { organizationId: org, name: "Ramadan" } });
    expect(ramadan.toVerify).toBe(true);
    as(otherAdmin);
    expect((await actions.deleteRevenueEventAction(ramadan.id, {})).error).toMatch(/introuvable/);
    expect((await actions.updateRevenueEventAction(ramadan.id, {}, form({ name: "x y", category: "OTHER", startDate: D(1), endDate: D(2), type: "PERCENT", value: "1" }))).error).toMatch(/introuvable/);
    as(admin);
    expect((await actions.updateRevenueEventAction(ramadan.id, {}, form({ name: "Ramadan", category: "RELIGIOUS", startDate: "2027-02-08", endDate: "2027-03-09", type: "FIXED", value: "-150", toVerify: "on" }))).message).toMatch(/modifié/);
    expect(await db.revenueEvent.findUniqueOrThrow({ where: { id: ramadan.id } })).toMatchObject({ adjustmentType: "FIXED", amountCents: -15_000, percentBps: null });
    expect((await actions.createRevenueEventAction({}, form({ name: "Bad", category: "OTHER", startDate: D(5), endDate: D(1), type: "PERCENT", value: "10" }))).error).toMatch(/après/);
    expect((await actions.deleteRevenueEventAction(ramadan.id, {})).message).toMatch(/supprimé/);
  });

  it("monthly report: six months ending with this one, accepted suggestions counted by night", async () => {
    const rows = await homeReport(org, home, today);
    expect(rows).toHaveLength(6);
    expect(rows.at(-1)!.month).toBe(today.slice(0, 7));
    const total = rows.reduce((s, r) => s + r.accepted.accepted + r.accepted.automatic, 0);
    expect(total).toBeGreaterThan(0);
    expect(await homeReport(otherOrg, home, today).then((r) => r.every((m) => m.soldNights === 0 && m.accepted.accepted === 0))).toBe(true);
  });
});
