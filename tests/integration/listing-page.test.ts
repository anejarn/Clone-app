import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkStay, staySummary } from "@/lib/listing/stay";
import { addNights } from "@/lib/pricing/engine";
import { cancelBooking, createBooking, quoteStay } from "@/lib/server/bookings";
import { db } from "@/lib/server/db";
import { listingPage } from "@/lib/server/listing-page";
import { proxy } from "@/proxy";
import { day, findHome, makeUser, sigmaOrgId } from "./helpers";

/** /logements/[id] (V2-3, brought forward): what the page may show, and to whom it is a 404. */

const sigma = await sigmaOrgId();
const slug = `lp-${Date.now()}`;
let other: string;
let otherListing: string;
let draft: string;
let experience: string;
let home: Awaited<ReturnType<typeof findHome>>;
let owner: { email: string; phone: string | null; id: string };

beforeAll(async () => {
  home = await findHome({ place: "hivernage" });
  owner = await db.user.findUniqueOrThrow({ where: { id: home.ownerId }, select: { id: true, email: true, phone: true } });
  const place = await db.place.findUniqueOrThrow({ where: { slug: "hivernage" } });
  const base = {
    category: "HOME" as const,
    propertyType: "VILLA" as const,
    title: "Villa test page",
    description: "Test.",
    placeId: place.id,
    address: "12 rue secrète, Hivernage",
    lat: 31.62251,
    lng: -8.01281,
    maxGuests: 4,
    bedrooms: 2,
    beds: 2,
    bathrooms: 1,
    priceCents: 90_000,
  };
  draft = (await db.listing.create({ data: { ...base, organizationId: sigma, ownerId: home.ownerId, status: "DRAFT" } })).id;
  experience = (await db.listing.findFirstOrThrow({ where: { organizationId: sigma, category: "EXPERIENCE", status: "PUBLISHED" } })).id;
  other = (await db.organization.create({ data: { name: "Autre gestionnaire", slug } })).id;
  const otherOwner = await db.user.create({ data: { name: "Owner C", email: `${slug}-owner@test.sigma.test`, role: "OWNER", organizationId: other } });
  otherListing = (await db.listing.create({ data: { ...base, organizationId: other, ownerId: otherOwner.id } })).id;
});

afterAll(async () => {
  await db.listing.deleteMany({ where: { id: { in: [draft, otherListing] } } });
  await db.user.deleteMany({ where: { organizationId: other } });
  await db.organization.delete({ where: { id: other } });
});

describe("listingPage", () => {
  it("opens a published home of the organization only", async () => {
    expect(await listingPage(sigma, home.id)).toMatchObject({ id: home.id, place: { slug: "hivernage" } });
    expect(await listingPage(sigma, draft)).toBeNull();
    expect(await listingPage(sigma, experience)).toBeNull();
    expect(await listingPage(sigma, otherListing)).toBeNull();
    expect(await listingPage(sigma, "missing")).toBeNull();
    // The other organization's home is real: it opens in its own organization.
    expect(await listingPage(other, otherListing)).toMatchObject({ id: otherListing });
  });

  it("never carries the address, the exact location, the owner, the access codes or the terms", async () => {
    const full = await db.listing.findUniqueOrThrow({ where: { id: home.id } });
    const page = (await listingPage(sigma, home.id))!;
    const text = JSON.stringify(page);
    for (const key of ["address", "ownerId", "owner", "commissionBps", "managementType", "licenseNumber", "licenseExpiresAt", "lat", "lng", "guide", "guideAccessCodes", "subleaseRentCents", "notes"]) {
      expect(page, key).not.toHaveProperty(key);
    }
    expect(text).not.toContain(full.address);
    expect(text).not.toContain(owner.email);
    if (owner.phone) expect(text).not.toContain(owner.phone);
    expect(text).not.toContain(owner.id);
    expect(text).not.toMatch(/valueEnc|accessCode|"code"/);
    // The neighbourhood's centre, never the home's coordinates.
    expect(text).not.toContain(String(full.lat));
    expect(text).not.toContain(String(full.lng));
    // Season and event names stay internal; only prices and minimum stays reach the page.
    const ruleNames = (await db.priceRule.findMany({ where: { organizationId: sigma }, select: { name: true } })).map((r) => r.name);
    for (const name of ruleNames) expect(text, name).not.toContain(`"${name}"`);
    // Reviews: the site's only (Lot 9b).
    const reviewSources = await db.review.findMany({ where: { id: { in: page.reviews.map((r) => r.id) } }, select: { source: true } });
    expect(reviewSources.every((r) => r.source === "SITE")).toBe(true);
  });

  it("prices a stay from its calendar exactly as the server's quote, and takes a booking's nights at once", async () => {
    const page = (await listingPage(sigma, home.id))!;
    // A free stay far ahead, long enough for any seasonal minimum.
    const start = page.nights.findIndex((n, i) => i > 200 && page.nights.slice(i, i + 7).every((m) => m.free && m.arrival));
    const checkIn = page.nights[start].date;
    const c = checkStay(page.nights, checkIn, addNights(checkIn, 7));
    expect(c.ok).toBe(true);
    const checkOut = addNights(checkIn, Math.max(c.ok ? c.minNights : 7, home.minNights, 2));
    const q = await quoteStay(sigma, home.id, { checkIn, checkOut, adults: 2, children: 0, infants: 0, pets: 0 });
    const s = staySummary({
      listingId: home.id,
      checkIn,
      checkOut,
      nightPrices: page.nights.filter((n) => n.date >= checkIn && n.date < checkOut),
      cleaningFeeCents: page.cleaningFeeCents,
      guests: { adults: 2, children: 0, infants: 0 },
      tax: page.tax,
      eurRateMicros: page.eurRateMicros,
    });
    expect({ stay: s.stayCents, cleaning: s.cleaningFeeCents, total: s.totalCents }).toEqual({ stay: q.stayCents, cleaning: q.cleaningFeeCents, total: q.totalCents });

    const guest = await makeUser("PageGuest");
    const b = await createBooking(sigma, guest.id, { listingId: home.id, checkIn, checkOut, adults: 2, children: 0, infants: 0, pets: 0 });
    try {
      const after = (await listingPage(sigma, home.id))!;
      expect(after.nights.find((n) => n.date === checkIn)!.free).toBe(false);
      expect(checkStay(after.nights, checkIn, checkOut)).toMatchObject({ ok: false });
    } finally {
      // Frees the dates again for the other suites (and cancels the stay's field tasks).
      await cancelBooking(sigma, guest.id, b.id);
    }
  });
});

describe("proxy on /logements", () => {
  const answer = async (path: string) => {
    const res = await proxy(new NextRequest(`http://localhost:3000${path}`));
    return res.headers.get("x-middleware-rewrite");
  };
  it("lets a published home through and turns everything else into a 404", async () => {
    expect(await answer(`/logements/${home.id}`)).toBeNull();
    expect(await answer(`/logements/${home.id}/reserver?checkin=${day(300)}`)).toBeNull();
    for (const id of [draft, experience, otherListing, "missing", "%00", "x".repeat(65)]) {
      expect(await answer(`/logements/${id}`), id).toContain("/_logement-introuvable");
      expect(await answer(`/logements/${id}/reserver`), id).toContain("/_logement-introuvable");
    }
  });
});

describe("GET /api/listings/:id", () => {
  it("no longer sends the home's exact coordinates", async () => {
    const { GET } = await import("@/app/api/listings/[id]/route");
    const res = await GET(new Request(`http://localhost:3000/api/listings/${home.id}`), { params: Promise.resolve({ id: home.id }) } as Parameters<typeof GET>[1]);
    const body = await res.json();
    expect(body).not.toHaveProperty("lat");
    expect(body).not.toHaveProperty("address");
    expect(body.place).toMatchObject({ slug: "hivernage", lat: expect.any(Number) });
    const notPublished = await GET(new Request(`http://localhost:3000/api/listings/${draft}`), { params: Promise.resolve({ id: draft }) } as Parameters<typeof GET>[1]);
    expect(notPublished.status).toBe(404);
  });
});
