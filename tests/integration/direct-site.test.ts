import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/generated/prisma/enums";

/**
 * V2-3, site de réservation directe, through the real server actions and functions: promo codes (staff management,
 * applied to a direct booking — discount on the nights only, tax untouched —, uses, one per guest, homes, dates;
 * recomputed by the server), the guide e-mailed in the guest's language once a direct booking is confirmed, the
 * neighbourhood pages' texts and the sitemap's paths, and availability always from the central calendar (nights blocked
 * by an iCal import refuse a direct booking). Refusals by role, isolation between organizations, also by RLS alone.
 * Two organizations created here; their rows are removed at the end.
 */
const ctx = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => ctx.headers,
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), updateTag: vi.fn(), refresh: vi.fn(), revalidateTag: vi.fn() }));

const actions = await import("@/app/admin/site/actions");
const channelActions = await import("@/app/admin/biens/channel-actions");
const { db } = await import("@/lib/server/db");
const { runInOrganization, runWithoutScope } = await import("@/lib/server/db-scope");
const { createBooking, cancelBooking, quoteStay } = await import("@/lib/server/bookings");
const { listPromoCodes } = await import("@/lib/server/promo");
const { sendGuideOnBooking } = await import("@/lib/server/guide/send");
const { neighbourhoodPage, neighbourhoods, publicPaths } = await import("@/lib/server/neighbourhoods");
const { syncFeed } = await import("@/lib/server/channels/sync");
const { addNights, isoNight } = await import("@/lib/pricing");
const { staffToday } = await import("@/lib/server/admin/bookings");
const { makeUser } = await import("./helpers");
const { signedInMember } = await import("./staff");

type Notification = import("@/lib/notifications").Notification;

const TAG = `DS${Date.now()}`;
const today = isoNight(staffToday());
const D = (n: number) => addNights(today, n);
const DENIED = /Connectez-vous|Accès refusé|double authentification/;

let org: string;
let otherOrg: string;
let admin: Headers;
let otherAdmin: Headers;
let home: string;
let home2: string;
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
const member = async (role: Role, organizationId: string, twoFactor = true) => (await signedInMember({ role, organizationId, twoFactor, name: `${role} ${TAG}` })).headers;
async function makeHome(organizationId: string, slug: string, title: string) {
  const place = await db.place.findFirstOrThrow({ where: { slug } });
  const owner = await db.user.create({ data: { name: `Propriétaire ${TAG}`, email: `owner-${TAG}-${Math.random().toString(36).slice(2, 8)}@test.sigma.test`, role: "OWNER", organizationId } });
  return (
    await db.listing.create({
      data: { title: `${title} ${TAG}`, titleTranslations: { es: `Casa ${TAG}` }, description: "x", organizationId, placeId: place.id, ownerId: owner.id, address: `Rue ${TAG}`, lat: 31.63, lng: -8.01, maxGuests: 4, minNights: 2, priceCents: 100_000, cleaningFeeCents: 26_000, commissionBps: 2000 },
    })
  ).id;
}
const stay = (listingId: string, from: number, to: number, promoCode?: string, locale?: "es" | "fr") => ({ listingId, checkIn: D(from), checkOut: D(to), adults: 2, children: 0, infants: 0, pets: 0, promoCode, locale });
const promoForm = (over: Record<string, string | string[]> = {}) => form({ code: `fid-${TAG}`, kind: "PERCENT", value: "10", minNights: "2", maxUses: "2", oncePerGuest: "on", active: "on", scope: "ALL", ...over });
const code = `FID-${TAG}`;

beforeAll(async () => {
  org = (await db.organization.create({ data: { name: `Directe ${TAG}`, slug: `ds-${TAG.toLowerCase()}` } })).id;
  otherOrg = (await db.organization.create({ data: { name: `Autre ${TAG}`, slug: `ds-other-${TAG.toLowerCase()}` } })).id;
  admin = await member("ADMIN", org);
  otherAdmin = await member("ADMIN", otherOrg);
  home = await makeHome(org, "hivernage", "Villa Hivernage");
  home2 = await makeHome(org, "hivernage", "Appartement Hivernage");
  otherHome = await makeHome(otherOrg, "hivernage", "Autre villa");
  refused.set("anonymous", new Headers());
  refused.set("agent", await member("AGENT", org));
  refused.set("owner", await member("OWNER", org, false));
  refused.set("admin without 2FA", await member("ADMIN", org, false));
});

beforeEach(() => as(admin));

afterAll(async () => {
  const orgs = { organizationId: { in: [org, otherOrg] } };
  await db.$transaction([
    db.promoRedemption.deleteMany({ where: orgs }),
    db.promoCodeListing.deleteMany({ where: orgs }),
    db.promoCode.deleteMany({ where: orgs }),
    db.neighbourhoodPage.deleteMany({ where: orgs }),
    db.task.deleteMany({ where: orgs }),
    db.guideLink.deleteMany({ where: orgs }),
    db.channelSyncRun.deleteMany({ where: orgs }),
    db.channelConflict.deleteMany({ where: orgs }),
    db.booking.deleteMany({ where: orgs }),
    db.priceReminder.deleteMany({ where: orgs }),
    db.channelFeed.deleteMany({ where: orgs }),
    db.listing.deleteMany({ where: orgs }),
  ]);
});

describe("who may do what", () => {
  it("refuses everyone but an associé with double authentification", async () => {
    for (const [who, h] of refused) {
      as(h);
      expect((await actions.createPromoAction({}, promoForm())).error, who).toMatch(DENIED);
      expect((await actions.updatePromoAction("x1", {}, promoForm())).error, who).toMatch(DENIED);
      expect((await actions.deletePromoAction("x1")).error, who).toMatch(DENIED);
      expect((await actions.saveNeighbourhoodAction("hivernage", {}, form({ intro_fr: "Piraté" }))).error, who).toMatch(DENIED);
    }
    expect(await db.promoCode.count({ where: { organizationId: org } })).toBe(0);
    expect(await db.neighbourhoodPage.count({ where: { organizationId: org } })).toBe(0);
  });
});

describe("promo codes", () => {
  let id: string;
  it("are created by an associé, validated, unique in the organization", async () => {
    expect((await actions.createPromoAction({}, promoForm({ value: "0", code: "x" }))).error).toMatch(/code, valeur/);
    expect((await actions.createPromoAction({}, promoForm())).message).toBe("Code créé.");
    expect((await actions.createPromoAction({}, promoForm())).error).toBe("Ce code existe déjà.");
    // Same code in another organization: allowed, separate.
    as(otherAdmin);
    expect((await actions.createPromoAction({}, promoForm({ value: "50" }))).message).toBe("Code créé.");
    as(admin);
    const codes = await listPromoCodes(org);
    expect(codes).toHaveLength(1);
    expect(codes[0]).toMatchObject({ code, kind: "PERCENT", percentBps: 1_000, minNights: 2, maxUses: 2, oncePerGuest: true, uses: 0 });
    id = codes[0].id;
    expect(await db.auditLog.count({ where: { organizationId: org, action: "promo.created" } })).toBe(1);
  });

  it("another organization can neither see, change nor delete them (also by RLS alone)", async () => {
    as(otherAdmin);
    expect((await actions.updatePromoAction(id, {}, promoForm({ value: "90" }))).error).toBe("Code introuvable.");
    expect((await actions.deletePromoAction(id)).error).toBe("Code introuvable.");
    expect((await listPromoCodes(otherOrg)).map((c) => c.id)).not.toContain(id);
    expect(await runInOrganization(otherOrg, () => db.promoCode.count({ where: { organizationId: org } }))).toBe(0);
    expect(await runWithoutScope(() => db.promoCode.count())).toBe(0);
    expect((await db.promoCode.findUniqueOrThrow({ where: { id } })).percentBps).toBe(1_000);
  });

  it("applies to a direct booking: nights only, cleaning and tax untouched, recorded with its use", async () => {
    const guest = await makeUser("Fidele");
    const q = await quoteStay(org, home, stay(home, 100, 103));
    const b = await createBooking(org, guest.id, stay(home, 100, 103, ` ${code.toLowerCase()} `));
    expect(b.discountCents).toBe(30_000); // 10 % of 3 × 1 000 MAD
    expect(b.totalCents).toBe(q.totalCents - 30_000);
    expect(b.cleaningFeeCents).toBe(26_000);
    expect(await db.promoRedemption.findUniqueOrThrow({ where: { bookingId: b.id } })).toMatchObject({ promoCodeId: id, guestId: guest.id, discountCents: 30_000 });
    // One use per guest.
    await expect(createBooking(org, guest.id, stay(home, 110, 113, code))).rejects.toMatchObject({ status: 422, code: "PROMO_ALREADY_USED" });
    // Two uses at most (confirmed bookings).
    const g2 = await makeUser("Deux");
    await createBooking(org, g2.id, stay(home, 120, 122, code));
    const g3 = await makeUser("Trois");
    await expect(createBooking(org, g3.id, stay(home, 130, 132, code))).rejects.toMatchObject({ code: "PROMO_USED_UP" });
    // A cancelled booking gives its use back.
    await cancelBooking(org, guest.id, b.id);
    const b3 = await createBooking(org, g3.id, stay(home, 130, 132, code));
    expect(b3.discountCents).toBe(20_000);
    // Refused when it was used: turn it off instead.
    expect((await actions.deletePromoAction(id)).error).toMatch(/désactivez-le/);
  });

  it("checks length, homes, dates and the organization; a refused code books nothing", async () => {
    const g = await makeUser("Conditions");
    expect((await actions.createPromoAction({}, promoForm({ code: `LONG-${TAG}`, minNights: "5", maxUses: "", oncePerGuest: "" }))).message).toBe("Code créé.");
    await expect(createBooking(org, g.id, stay(home, 140, 142, `LONG-${TAG}`))).rejects.toMatchObject({ code: "PROMO_MIN_NIGHTS" });
    expect((await actions.createPromoAction({}, promoForm({ code: `VILLA-${TAG}`, scope: "SOME", listingIds: [home2], maxUses: "", oncePerGuest: "" }))).message).toBe("Code créé.");
    await expect(createBooking(org, g.id, stay(home, 140, 142, `VILLA-${TAG}`))).rejects.toMatchObject({ code: "PROMO_LISTING" });
    expect((await actions.createPromoAction({}, promoForm({ code: `OTHERHOME-${TAG}`, scope: "SOME", listingIds: [otherHome] }))).error).toBe("Code introuvable.");
    expect((await actions.createPromoAction({}, promoForm({ code: `OLD-${TAG}`, validFrom: D(-30), validUntil: D(-1), maxUses: "", oncePerGuest: "" }))).message).toBe("Code créé.");
    await expect(createBooking(org, g.id, stay(home, 140, 142, `OLD-${TAG}`))).rejects.toMatchObject({ code: "PROMO_EXPIRED" });
    expect((await actions.createPromoAction({}, promoForm({ code: `SOON-${TAG}`, validFrom: D(10), maxUses: "", oncePerGuest: "" }))).message).toBe("Code créé.");
    await expect(createBooking(org, g.id, stay(home, 140, 142, `SOON-${TAG}`))).rejects.toMatchObject({ code: "PROMO_NOT_YET" });
    expect((await actions.createPromoAction({}, promoForm({ code: `BIG-${TAG}`, kind: "FIXED", value: "50000", maxUses: "", oncePerGuest: "" }))).message).toBe("Code créé.");
    const big = await createBooking(org, g.id, stay(home2, 140, 142, `BIG-${TAG}`));
    // Never more than the nights: the cleaning fee is still due.
    expect(big).toMatchObject({ discountCents: 200_000, totalCents: 26_000 });
    // The other organization's code with the same name is unknown here: theirs is 50 %, ours 10 % (used up).
    const otherCode = await db.promoCode.findFirstOrThrow({ where: { organizationId: otherOrg } });
    await expect(createBooking(org, g.id, stay(home, 150, 152, `NOPE-${TAG}`))).rejects.toMatchObject({ code: "PROMO_UNKNOWN" });
    expect(otherCode.percentBps).toBe(5_000);
    expect(await db.booking.count({ where: { organizationId: org, checkIn: new Date(`${D(140)}T00:00:00Z`), listingId: home } })).toBe(0);
  });
});

describe("the guide is sent when a direct booking is confirmed", () => {
  it("e-mails the guide link in the booking's language through the notifier, never the access codes", async () => {
    const sent: Notification[] = [];
    const notifier = { name: "test", channels: ["email" as const], send: async (n: Notification) => (sent.push(n), { delivered: true, channel: "email" as const }) };
    const guest = await makeUser("Huesped");
    const b = await createBooking(org, guest.id, stay(home, 160, 163, undefined, "es"));
    expect(await sendGuideOnBooking(org, b.id, notifier)).toEqual({ sent: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: "guide", to: { email: guest.email }, channels: ["email"] });
    expect(sent[0].subject).toBe(`Su guía de bienvenida · Casa ${TAG}`);
    expect(sent[0].text).toMatch(/Su reserva en Casa .* está confirmada\. Su guía de bienvenida está lista: http.*\/guide\/[A-Za-z0-9_-]+\?lang=es/);
    expect(await db.guideLink.count({ where: { bookingId: b.id } })).toBe(1);
    expect(await db.auditLog.findFirst({ where: { organizationId: org, action: "guide.sent_on_booking", targetId: b.id } })).toMatchObject({ details: { delivered: true, locale: "es" } });
    // Without a provider nothing leaves; a cancelled stay or another organization's booking sends nothing.
    expect(await sendGuideOnBooking(org, b.id, { name: "none", send: async () => ({ delivered: false, channel: null }) })).toEqual({ sent: false, reason: "NO_PROVIDER" });
    expect(await sendGuideOnBooking(otherOrg, b.id, notifier)).toEqual({ sent: false, reason: "NOT_FOUND" });
    expect(sent).toHaveLength(1);
  });
});

describe("availability always from the central calendar", () => {
  let server: http.Server;
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("refuses a direct booking on nights an iCal import blocked", async () => {
    const ymd = (iso: string) => iso.replaceAll("-", "");
    const body = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Test//EN", "BEGIN:VEVENT", `UID:blk-${TAG}`, `DTSTART;VALUE=DATE:${ymd(D(200))}`, `DTEND;VALUE=DATE:${ymd(D(204))}`, "SUMMARY:Reserved", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
    server = http.createServer((_req, res) => res.writeHead(200, { "Content-Type": "text/calendar" }).end(body));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/cal.ics`;
    expect((await quoteStay(org, home2, stay(home2, 201, 203))).available).toBe(true);
    const r = await channelActions.setImportUrlAction(home2, "AIRBNB", {}, form({ url }));
    expect(r.error).toBeUndefined();
    const feed = await db.channelFeed.findUniqueOrThrow({ where: { listingId_source: { listingId: home2, source: "AIRBNB" } } });
    expect(await syncFeed(feed.id, { trigger: "MANUAL" })).toMatchObject({ outcome: "SUCCESS", created: 1 });
    expect((await quoteStay(org, home2, stay(home2, 201, 203))).available).toBe(false);
    const guest = await makeUser("Bloque");
    await expect(createBooking(org, guest.id, stay(home2, 201, 203))).rejects.toMatchObject({ status: 409, code: "UNAVAILABLE" });
    await expect(createBooking(org, guest.id, stay(home2, 203, 206))).rejects.toMatchObject({ code: "UNAVAILABLE" });
    // Right after the imported stay: free.
    expect((await createBooking(org, guest.id, stay(home2, 204, 206))).status).toBe("CONFIRMED");
  });
});

describe("neighbourhood pages", () => {
  it("exist where a home is published; texts by language, saved by an associé, never another organization's", async () => {
    expect((await neighbourhoods(org)).map((n) => n.slug)).toEqual(["hivernage"]);
    expect((await neighbourhoodPage(org, "medina"))).toBeNull();
    expect((await neighbourhoodPage(org, "../x"))).toBeNull();
    expect((await actions.saveNeighbourhoodAction("hivernage", {}, form({ intro_fr: "Notre sélection à l'Hivernage.", body_fr: "Un.\n\nDeux.", intro_en: "Our homes in Hivernage." }))).message).toBe("Textes enregistrés.");
    expect((await actions.saveNeighbourhoodAction("atlantide", {}, form({ intro_fr: "x" }))).error).toBe("Quartier introuvable.");
    const page = await neighbourhoodPage(org, "hivernage");
    expect(page).toMatchObject({ homes: 2, texts: { fr: { intro: "Notre sélection à l'Hivernage.", body: "Un.\n\nDeux." }, en: { intro: "Our homes in Hivernage.", body: "" } } });
    expect((await neighbourhoods(org))[0].languages.sort()).toEqual(["en", "fr"]);
    expect((await neighbourhoodPage(otherOrg, "hivernage"))?.texts).toEqual({});
    expect(await runInOrganization(otherOrg, () => db.neighbourhoodPage.count({ where: { organizationId: org } }))).toBe(0);
    const paths = (await publicPaths(org)).map((p) => p.path);
    expect(paths).toEqual(expect.arrayContaining(["/", "/aide", "/quartiers/hivernage", "/s/hivernage/homes", `/logements/${home}`]));
    expect(paths).not.toContain(`/logements/${otherHome}`);
    expect(await db.auditLog.count({ where: { organizationId: org, action: "neighbourhood_page.updated" } })).toBe(1);
  });
});
