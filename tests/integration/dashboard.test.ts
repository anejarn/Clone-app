import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as indicatorsApi } from "@/app/api/admin/dashboard/indicateurs/route";
import { canSeeDashboardIndicators } from "@/lib/admin/sections";
import { resolvePeriod } from "@/lib/dashboard/period";
import { syncBookingFinance } from "@/lib/finance/post";
import type { Role } from "@/lib/generated/prisma/enums";
import { dashboardIndicators, lateCleanings } from "@/lib/server/admin/dashboard";
import { db } from "@/lib/server/db";
import { makeUser } from "./helpers";
import { signedInMember } from "./staff";

/**
 * The dashboard's indicators (Lot 8b) on real rows: stays written in the database and their splits computed by the
 * finances (syncBookingFinance), an owner block, a cancellation with an amount kept, a platform stay without amount, a
 * stay across two months, reviews, a late cleaning before an arrival. Checks the figures against the hand count, the
 * home filter, the API's roles (anonymous, guest, owner, agent, associé without double authentification) and that two
 * organizations never see each other's figures. Everything is in organizations this file creates, in March–April 2025
 * (custom period), so no seeded stay interferes. The journal is append-only: its entries stay in this file's
 * organizations; homes, stays, tasks and reviews are removed at the end.
 */

const TAG = `D${Date.now()}`;
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
let org: string;
let otherOrg: string;
let homeA: string;
let homeB: string;
let otherHome: string;
let adminId: string;
const headers = new Map<string, Headers>();

async function makeHome(organizationId: string, ownerId: string) {
  const place = await db.place.findFirstOrThrow({ where: { slug: "medina" } });
  return (
    await db.listing.create({
      data: { title: `Riad tableau ${TAG} ${Math.random().toString(36).slice(2, 6)}`, description: "x", organizationId, placeId: place.id, ownerId, address: `Derb ${TAG}`, lat: 31.63, lng: -7.99, maxGuests: 4, priceCents: 100_000, cleaningFeeCents: 20_000 },
    })
  ).id;
}

/** A direct stay at 1 000 MAD a night + cleaning, split by the finances. */
async function directStay(organizationId: string, listingId: string, checkIn: string, checkOut: string, nights: number, cleaning = 20_000) {
  const b = await db.booking.create({
    data: { organizationId, listingId, source: "DIRECT", guestName: "Voyageuse", checkIn: utc(checkIn), checkOut: utc(checkOut), adults: 2, nightlyCents: 100_000, cleaningFeeCents: cleaning, serviceFeeCents: 0, totalCents: nights * 100_000 + cleaning },
  });
  await syncBookingFinance(db, b.id, { actorId: adminId });
  return b.id;
}

const period = resolvePeriod({ periode: "personnalisee", du: "2025-03-01", au: "2025-03-31" }, "2026-10-24");
const call = (h: Headers, qs = "periode=personnalisee&du=2025-03-01&au=2025-03-31") => indicatorsApi(new Request(`http://localhost:3100/api/admin/dashboard/indicateurs?${qs}`, { headers: h }));

beforeAll(async () => {
  org = (await db.organization.create({ data: { name: `Tableau ${TAG}`, slug: `dash-${TAG.toLowerCase()}` } })).id;
  otherOrg = (await db.organization.create({ data: { name: `Autre ${TAG}`, slug: `dash-other-${TAG.toLowerCase()}` } })).id;
  const member = async (name: string, role: Role, organizationId: string | null, twoFactor = true) => {
    const m = await signedInMember({ role, organizationId, twoFactor, name: `${role} ${TAG}` });
    headers.set(name, m.headers);
    return m.user.id;
  };
  adminId = await member("admin", "ADMIN", org);
  await member("otherAdmin", "ADMIN", otherOrg);
  await member("agent", "AGENT", org);
  await member("admin without 2FA", "ADMIN", org, false);
  await member("guest", "GUEST", null, false);
  const owner = await member("owner", "OWNER", org, false);
  const otherOwner = await member("otherOwner", "OWNER", otherOrg, false);
  headers.set("anonymous", new Headers());
  homeA = await makeHome(org, owner);
  homeB = await makeHome(org, owner);
  otherHome = await makeHome(otherOrg, otherOwner);

  // Home A, March 2025 (31 nights):
  // - direct stay 03/03 → 06/03: 3 nights, 3 000 MAD of accommodation + 200 MAD cleaning;
  await directStay(org, homeA, "2025-03-03", "2025-03-06", 3);
  // - direct stay across months 30/03 → 02/04: 2 nights in March (2 000 MAD), 1 in April;
  await directStay(org, homeA, "2025-03-30", "2025-04-02", 3, 0);
  // - owner block 10/03 → 20/03: 10 nights out of the available ones;
  await db.booking.create({ data: { organizationId: org, listingId: homeA, source: "OWNER", checkIn: utc("2025-03-10"), checkOut: utc("2025-03-20"), adults: 0 } });
  // - a cancelled direct stay 21/03 → 23/03 of which 500 MAD were kept;
  const cancelled = await directStay(org, homeA, "2025-03-21", "2025-03-23", 2);
  await db.booking.update({ where: { id: cancelled }, data: { status: "CANCELLED", cancelledAt: new Date() } });
  await db.bookingFinance.update({ where: { bookingId: cancelled }, data: { grossOverrideCents: 50_000 } });
  await syncBookingFinance(db, cancelled, { actorId: adminId });
  // Home B: an Airbnb stay without amount yet (iCal), 05/03 → 09/03: 4 nights sold, no revenue.
  await db.booking.create({ data: { organizationId: org, listingId: homeB, source: "AIRBNB", externalRef: `HM${TAG}`, checkIn: utc("2025-03-05"), checkOut: utc("2025-03-09"), adults: 1 } });
  // The other organization: a big stay that must never show in Sigma's figures.
  await directStay(otherOrg, otherHome, "2025-03-01", "2025-03-31", 30);

  // Reviews: two in March on home A (5 and 4), one in February (outside), one in the other organization.
  const guest = await makeUser("Avis");
  await db.review.createMany({
    data: [
      { organizationId: org, listingId: homeA, authorId: guest.id, rating: 5, body: "Parfait séjour.", createdAt: new Date("2025-03-12T10:00:00Z") },
      { organizationId: org, listingId: homeA, authorId: guest.id, rating: 4, body: "Très bien situé.", createdAt: new Date("2025-03-31T22:30:00Z") }, // 31/03 23:30 in Marrakech
      { organizationId: org, listingId: homeA, authorId: guest.id, rating: 2, body: "Bruyant la nuit.", createdAt: new Date("2025-02-28T12:00:00Z") },
      { organizationId: otherOrg, listingId: otherHome, authorId: guest.id, rating: 1, body: "Autre maison.", createdAt: new Date("2025-03-15T12:00:00Z") },
    ],
  });
});

afterAll(async () => {
  const orgs = [org, otherOrg];
  await db.$transaction([
    db.$queryRaw`SELECT set_config('sigma.ledger_reset', 'on', true)`,
    db.review.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.task.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.booking.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.listing.deleteMany({ where: { organizationId: { in: orgs } } }),
  ]);
});

describe("indicators on real rows", () => {
  it("March 2025, every home: occupancy, ADR, RevPAR as counted by hand", async () => {
    const { metrics: m } = await dashboardIndicators(org, period);
    // 2 homes × 31 nights = 62; minus 10 owner nights = 52 available. Sold: 3 + 2 (A) + 4 (B, no amount) = 9.
    expect(m).toMatchObject({ homes: 2, days: 31, capacityNights: 62, ownerBlockedNights: 10, availableNights: 52, soldNights: 9, nightsWithoutAmount: 4 });
    // Accommodation 3 000 + 2 000 MAD; cleaning (200 MAD) is in the gross only.
    expect(m.revenueCents).toBe(500_000);
    expect(m.grossCents).toBe(520_000);
    expect(m.adrCents).toBe(100_000); // 5 000 MAD ÷ 5 nights with an amount
    expect(m.occupancyBps).toBe(1731); // 9 ÷ 52
    expect(m.revparCents).toBe(9615); // 5 000 MAD ÷ 52, to the centime
    expect(m.cancelledRetainedCents).toBe(50_000);
    const by = Object.fromEntries(m.bySource.map((s) => [s.source, s]));
    expect(by.DIRECT).toMatchObject({ soldNights: 5, revenueCents: 500_000, shareBps: 10_000 });
    expect(by.AIRBNB).toMatchObject({ soldNights: 4, revenueCents: 0, nightsWithoutAmount: 4, adrCents: null });
  });

  it("the stay across two months puts its third night in April", async () => {
    const april = resolvePeriod({ periode: "personnalisee", du: "2025-04-01", au: "2025-04-30" }, "2026-10-24");
    const { metrics: m } = await dashboardIndicators(org, april, homeA);
    expect(m).toMatchObject({ homes: 1, availableNights: 30, soldNights: 1, revenueCents: 100_000, adrCents: 100_000 });
  });

  it("filter by home; a home of another organization (or unknown) drops the filter", async () => {
    const a = await dashboardIndicators(org, period, homeA);
    expect(a.listingId).toBe(homeA);
    expect(a.metrics).toMatchObject({ homes: 1, availableNights: 21, soldNights: 5, revenueCents: 500_000, occupancyBps: 2381 });
    for (const id of [otherHome, "inconnu"]) {
      const r = await dashboardIndicators(org, period, id);
      expect(r.listingId).toBeNull();
      expect(r.metrics.homes).toBe(2);
    }
  });

  it("reviews of the period (local Marrakech days) and of all time; none in an empty period", async () => {
    const r = await dashboardIndicators(org, period);
    expect(r.reviews.period).toMatchObject({ count: 2, averageHundredths: 450 });
    expect(r.reviews.allTime).toMatchObject({ count: 3, averageHundredths: 367 });
    const empty = await dashboardIndicators(org, resolvePeriod({ periode: "personnalisee", du: "2024-06-01", au: "2024-06-30" }, "2026-10-24"));
    expect(empty.reviews.period).toMatchObject({ count: 0, averageHundredths: null });
    expect(empty.metrics).toMatchObject({ soldNights: 0, revenueCents: 0, adrCents: null, occupancyBps: 0 });
  });

  it("an organization without homes: nothing to divide by", async () => {
    const lonely = (await db.organization.create({ data: { name: `Vide ${TAG}`, slug: `dash-empty-${TAG.toLowerCase()}` } })).id;
    const r = await dashboardIndicators(lonely, period);
    expect(r.metrics).toMatchObject({ homes: 0, availableNights: 0, occupancyBps: null, revparCents: null, adrCents: null });
    await db.organization.delete({ where: { id: lonely } });
  });
});

describe("late cleanings", () => {
  it("a cleaning whose window is over, with the next arrival in the home; done or cancelled ones are not late", async () => {
    const now = new Date("2025-03-02T18:00:00Z");
    const task = (status: "TODO" | "DONE" | "CANCELLED", listingId = homeA) =>
      db.task.create({
        data: {
          organizationId: org,
          listingId,
          type: "CLEANING",
          status,
          title: "Ménage ponctuel",
          scheduledDate: utc("2025-03-02"),
          startsAt: new Date("2025-03-02T10:00:00Z"),
          endsAt: new Date("2025-03-02T14:00:00Z"),
          ...(status === "DONE" && { startedAt: new Date("2025-03-02T10:00:00Z"), completedAt: new Date("2025-03-02T12:00:00Z") }),
          ...(status === "CANCELLED" && { cancelledAt: new Date("2025-03-02T09:00:00Z") }),
        },
      });
    const late = await task("TODO");
    await task("DONE");
    await task("CANCELLED");
    const r = await lateCleanings(org, now);
    expect(r.count).toBe(1);
    expect(r.items).toMatchObject([{ id: late.id, status: "TODO", assigneeName: null, nextArrival: utc("2025-03-03"), imminent: true }]);
    // Before its window ends, it isn't late; the other organization has none.
    expect((await lateCleanings(org, new Date("2025-03-02T13:00:00Z"))).count).toBe(0);
    expect((await lateCleanings(otherOrg, now)).count).toBe(0);
  });
});

describe("GET /api/admin/dashboard/indicateurs", () => {
  it("refuses anonymous (401), guests, owners and agents (403), and associés without 2FA", async () => {
    expect((await call(headers.get("anonymous")!)).status).toBe(401);
    for (const p of ["guest", "owner", "agent"]) {
      const r = await call(headers.get(p)!);
      expect(r.status, p).toBe(403);
      expect((await r.json()).error.code).toBe("FORBIDDEN");
    }
    expect((await (await call(headers.get("admin without 2FA")!)).json()).error.code).toBe("TWO_FACTOR_REQUIRED");
  });

  it("only associés see the indicators on /admin (agents keep their day-to-day cards, owners their portal)", () => {
    expect((["ADMIN", "AGENT", "OWNER", "GUEST"] as Role[]).map(canSeeDashboardIndicators)).toEqual([true, false, false, false]);
  });

  it("answers the caller's organization, not cached, and never another organization's figures", async () => {
    const r = await call(headers.get("admin")!);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toContain("no-store");
    const body = await r.json();
    expect(body.period).toMatchObject({ key: "personnalisee", from: "2025-03-01", to: "2025-03-31" });
    expect(body.metrics).toMatchObject({ homes: 2, soldNights: 9, revenueCents: 500_000 });
    expect(body.reviews.period.count).toBe(2);

    const other = await (await call(headers.get("otherAdmin")!)).json();
    expect(other.metrics).toMatchObject({ homes: 1, soldNights: 30, revenueCents: 3_000_000 });
    expect(other.reviews.period).toMatchObject({ count: 1, averageHundredths: 100 });
    // Asking for a home of the other organization changes nothing.
    const sneaky = await (await call(headers.get("otherAdmin")!, `periode=personnalisee&du=2025-03-01&au=2025-03-31&bien=${homeA}`)).json();
    expect(sneaky.listingId).toBeNull();
    expect(sneaky.metrics).toEqual(other.metrics);
  });

  it("invalid custom dates fall back to this month, with the reason", async () => {
    const body = await (await call(headers.get("admin")!, "periode=personnalisee&du=2025-03-31&au=2025-03-01")).json();
    expect(body.period.key).toBe("mois");
    expect(body.period.error).toContain("avant");
  });
});
