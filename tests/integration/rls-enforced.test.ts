import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";
import { GET as dashboardApi } from "@/app/api/admin/dashboard/route";
import { GET as listingsApi } from "@/app/api/listings/route";
import { dashboardCounts } from "@/lib/server/admin/dashboard";
import { checkAccess } from "@/lib/server/authz";
import { db, systemDb } from "@/lib/server/db";
import { currentScope, setDefaultScope } from "@/lib/server/db-scope";
import { getGuestGuide } from "@/lib/server/guide/guest";
import { checkHealth } from "@/lib/server/health";
import { bindRequestToOrganization, rlsEnabled, runAsSystem, runInOrganization, runWithoutScope } from "@/lib/server/rls";
import { sigmaOrgId } from "./helpers";
import { signedInMember } from "./staff";

/**
 * Row-level security enforced for every request (lib/server/db-scope.ts, migration 20261202090000_rls_enforced), with
 * DATABASE_RLS=on as in production. The queries below deliberately forget the organizationId filter: the database
 * alone must keep organization B's rows away from organization A's scope. The « web request » cases run the real
 * authorization helpers and route handlers inside a Next.js work store with the web server's default (no scope).
 */

const sigma = await sigmaOrgId();
const TAG = `rlsx-${Date.now()}`;
const FIXTURES = { kind: "system", reason: "integration test fixtures" } as const;
let other: string;
let otherListing: string;
let otherPhoto: string;
let otherTemplate: string;
let otherAdmin: string;
let sigmaHeaders: Headers;
let otherHeaders: Headers;

/** Runs fn as the web server would: inside a request, nothing scoped unless the code binds it. */
async function asWebRequest<T>(fn: () => Promise<T>): Promise<T> {
  setDefaultScope({ kind: "none" });
  try {
    return await workAsyncStorage.run({ route: "/test" } as unknown as WorkStore, fn);
  } finally {
    setDefaultScope(FIXTURES);
  }
}

beforeAll(async () => {
  other = (await db.organization.create({ data: { name: "Autre gestionnaire RLS", slug: TAG } })).id;
  const owner = await db.user.create({ data: { name: "Owner RLS", email: `${TAG}-owner@test.sigma.test`, role: "OWNER", organizationId: other } });
  const place = await db.place.findUniqueOrThrow({ where: { slug: "hivernage" } });
  const l = await db.listing.create({
    data: {
      organizationId: other, category: "HOME", propertyType: "VILLA", title: `Villa ${TAG}`, description: "Autre organisation.",
      placeId: place.id, ownerId: owner.id, address: "1 rue de test, Marrakech", lat: place.lat, lng: place.lng,
      maxGuests: 4, bedrooms: 2, beds: 2, bathrooms: 1, priceCents: 10_000,
      amenities: { create: [{ amenityId: "piscine" }] },
      photos: { create: [{ url: "https://picsum.photos/seed/rlsx/720/684", position: 0 }] },
    },
    include: { photos: true },
  });
  otherListing = l.id;
  otherPhoto = l.photos[0].id;
  otherTemplate = (await db.messageTemplate.create({ data: { organizationId: other, name: `Modèle ${TAG}`, bodies: { fr: "Bonjour" } } })).id;
  const b = await signedInMember({ role: "ADMIN", organizationId: other, twoFactor: true });
  otherAdmin = b.user.id;
  otherHeaders = b.headers;
  sigmaHeaders = (await signedInMember({ role: "ADMIN", organizationId: sigma, twoFactor: true })).headers;
});

afterAll(async () => {
  await db.messageTemplate.deleteMany({ where: { organizationId: other } });
  await db.auditLog.deleteMany({ where: { organizationId: other } });
  await db.listing.deleteMany({ where: { organizationId: other } });
  await db.user.deleteMany({ where: { organizationId: other, role: "OWNER" } });
  // The admin is removed by cleanup-accounts (test domain); it must leave the organization first.
  await db.session.deleteMany({ where: { userId: otherAdmin } });
  await db.twoFactor.deleteMany({ where: { userId: otherAdmin } });
  await db.account.deleteMany({ where: { userId: otherAdmin } });
  await db.user.delete({ where: { id: otherAdmin } });
  await db.organization.delete({ where: { id: other } });
});

describe("row-level security, enforced", () => {
  it("is on in this suite, as in production", () => {
    expect(rlsEnabled()).toBe(true);
    expect(currentScope()).toEqual(FIXTURES);
  });

  it("A's scope reads none of B's rows, even when the code forgets the organizationId filter", async () => {
    await runInOrganization(sigma, async () => {
      expect(await db.listing.findMany({ where: { id: otherListing } })).toEqual([]);
      expect(await db.listing.count({ where: { organizationId: other } })).toBe(0);
      expect(await db.photo.findMany({ where: { listingId: otherListing } })).toEqual([]);
      expect(await db.photo.findUnique({ where: { id: otherPhoto } })).toBeNull();
      expect(await db.listingAmenity.count({ where: { listingId: otherListing } })).toBe(0);
      expect(await db.messageTemplate.findUnique({ where: { id: otherTemplate } })).toBeNull();
      expect(await db.organization.findMany({ select: { id: true } })).toEqual([{ id: sigma }]);
      expect(await db.session.count({ where: { userId: otherAdmin } })).toBe(0);
      expect(await db.twoFactor.count({ where: { userId: otherAdmin } })).toBe(0);
      expect(await db.account.count({ where: { userId: otherAdmin } })).toBe(0);
      // Nested reads go through the same policies.
      const withPhotos = await db.listing.findMany({ where: { organizationId: sigma }, take: 3, select: { photos: { select: { listingId: true } } } });
      expect(withPhotos.length).toBeGreaterThan(0);
      // Users stay readable (guests' names on bookings; e-mail unique on the platform): documented choice.
      expect(await db.user.findUnique({ where: { id: otherAdmin }, select: { id: true } })).toEqual({ id: otherAdmin });
    });
    // B sees its own rows through the same code.
    await runInOrganization(other, async () => {
      expect(await db.listing.count()).toBe(1);
      expect(await db.photo.count()).toBe(1);
      expect(await db.messageTemplate.count()).toBe(1);
    });
  });

  it("A's scope can't change, remove or create B's rows", async () => {
    await runInOrganization(sigma, async () => {
      expect((await db.messageTemplate.updateMany({ where: { id: otherTemplate }, data: { name: "piraté" } })).count).toBe(0);
      expect((await db.listing.deleteMany({ where: { id: otherListing } })).count).toBe(0);
      expect((await db.photo.updateMany({ where: { id: otherPhoto }, data: { alt: "piraté" } })).count).toBe(0);
      await expect(db.listing.update({ where: { id: otherListing }, data: { title: "piraté" } })).rejects.toThrow();
      await expect(db.photo.create({ data: { listingId: otherListing, url: "https://example.test/x.jpg", position: 9 } })).rejects.toThrow();
      await expect(db.messageTemplate.create({ data: { organizationId: other, name: `Intrus ${TAG}`, bodies: {} } })).rejects.toThrow();
      expect((await db.user.updateMany({ where: { id: otherAdmin }, data: { name: "piraté" } })).count).toBe(0);
      expect((await db.session.deleteMany({ where: { userId: otherAdmin } })).count).toBe(0);
      // A transaction opened under the scope keeps it for all its statements.
      const inTx = await db.$transaction(async (tx) => [await tx.listing.count({ where: { organizationId: other } }), await tx.organization.count()]);
      expect(inTx).toEqual([0, 1]);
    });
    const after = await systemDb.listing.findUniqueOrThrow({ where: { id: otherListing }, include: { photos: true } });
    expect(after.title).toBe(`Villa ${TAG}`);
    expect(after.photos.map((p) => p.alt)).toEqual([""]);
    expect((await systemDb.messageTemplate.findUniqueOrThrow({ where: { id: otherTemplate } })).name).toBe(`Modèle ${TAG}`);
    expect((await systemDb.user.findUniqueOrThrow({ where: { id: otherAdmin } })).name).not.toBe("piraté");
    expect(await systemDb.session.count({ where: { userId: otherAdmin } })).toBeGreaterThan(0);
  });

  it("fails closed: a query nobody scoped reads and writes nothing", async () => {
    await runWithoutScope(async () => {
      expect(await db.listing.count()).toBe(0);
      expect(await db.organization.count()).toBe(0);
      expect(await db.booking.findMany({ take: 1 })).toEqual([]);
      await expect(db.messageTemplate.create({ data: { organizationId: sigma, name: `Sans portée ${TAG}`, bodies: {} } })).rejects.toThrow();
      // Tables sigma_app never touches: refused outright.
      await expect(db.scheduledJob.findMany()).rejects.toThrow();
      await expect(db.verification.findMany()).rejects.toThrow();
    });
    // The web server's default, inside a request no helper bound.
    await asWebRequest(async () => {
      expect(currentScope()).toEqual({ kind: "none" });
      expect(await db.listing.count()).toBe(0);
    });
  });

  it("a request bound by checkAccess is confined to the member's organization", async () => {
    const sigmaListings = await systemDb.listing.count({ where: { organizationId: sigma } });
    await asWebRequest(async () => {
      expect(await checkAccess(["ADMIN"], { headers: sigmaHeaders })).toMatchObject({ ok: true, organizationId: sigma });
      expect(currentScope()).toEqual({ kind: "organization", organizationId: sigma });
      expect(await db.listing.count()).toBe(sigmaListings);
      expect(await db.listing.count({ where: { organizationId: other } })).toBe(0);
      // One request, one organization.
      expect(() => bindRequestToOrganization(other)).toThrow(/another organization/);
    });
    await asWebRequest(async () => {
      expect(await checkAccess(["ADMIN"], { headers: otherHeaders })).toMatchObject({ ok: true, organizationId: other });
      expect(await db.listing.count()).toBe(1);
    });
    // A refused access binds nothing.
    await asWebRequest(async () => {
      expect(await checkAccess(["ADMIN"], { headers: new Headers() })).toMatchObject({ ok: false });
      expect(currentScope()).toEqual({ kind: "none" });
    });
  });

  it("real route handlers work under the web default, each confined to its organization", async () => {
    const call = (headers: Headers) => asWebRequest(async () => (await dashboardApi(new Request("http://localhost:3100/api/admin/dashboard", { headers }))).json());
    const expected = await runInOrganization(sigma, () => dashboardCounts(sigma));
    expect(expected.listings).toBeGreaterThan(0);
    expect(await call(sigmaHeaders)).toEqual(expected);
    expect(await call(otherHeaders)).toMatchObject({ listings: 1, upcomingBookings: 0 });
    // The public catalogue binds the public organization (publicOrgId).
    const res = await asWebRequest(() => listingsApi(new Request("http://localhost:3100/api/listings?place=partout")));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { items?: { id: string }[] };
    expect(JSON.stringify(body)).not.toContain(otherListing);
    expect(body.items?.length ?? 0).toBeGreaterThan(0);
  });

  it("guest-token paths bind the token's organization (welcome guide)", async () => {
    const guide = await asWebRequest(async () => {
      const g = await getGuestGuide("demo-guide-current-stay-0000000000000000000");
      return { g, scope: currentScope() };
    });
    expect(guide.g).not.toBeNull();
    expect(guide.scope).toEqual({ kind: "organization", organizationId: sigma });
    // An unknown token binds nothing and reads nothing.
    const none = await asWebRequest(async () => ({ g: await getGuestGuide("x".repeat(43)), scope: currentScope() }));
    expect(none).toEqual({ g: null, scope: { kind: "none" } });
  });

  it("the documented bypasses use the owner role on purpose", async () => {
    // Better Auth and the organization lookup by slug: systemDb.
    expect(await systemDb.listing.count({ where: { organizationId: other } })).toBe(1);
    // Platform-wide health checks, from an unscoped request.
    const report = await asWebRequest(() => checkHealth());
    expect(report.checks.database.status).toBe("ok");
    expect(report.checks.migrations.status).toBe("ok");
    // An explicit system scope (the worker's default) sees every organization.
    expect(await runWithoutScope(() => runAsSystem("test", () => db.listing.count({ where: { organizationId: other } })))).toBe(1);
  });
});
