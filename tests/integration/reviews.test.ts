import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/generated/prisma/enums";

/**
 * Reviews (Lot 9b) through the real server actions and functions: the guest's review from the guide after the
 * departure (no account, once per stay, in the guide's language, internal: never public, never in the listing's rating),
 * the team's reply from a template (seen in the guide), a platform's review typed in (linked to its stay by the
 * reservation code), the dashboard's split by source, the {lien_avis} link of the J+1 message, and who may do what:
 * anonymous visitors, guests, owners, agents and an associé without double authentification are refused; another
 * organization's associé finds nothing (« introuvable »).
 *
 * Rows: two organizations of this file; stays written in the database (one ended 3 days ago, one to come). Removed at
 * the end (the journal's entries stay in this file's organizations).
 */
const ctx = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => ctx.headers,
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), updateTag: vi.fn(), refresh: vi.fn() }));

const act = await import("@/app/admin/avis/actions");
const { submitGuideReviewAction } = await import("@/app/guide/[token]/actions");
const { issueGuideLink } = await import("@/lib/server/guide/admin");
const { getGuestGuide, guideLookupLimiter } = await import("@/lib/server/guide/guest");
const { guideReviewClientLimiter, guideReviewStayLimiter } = await import("@/lib/server/guide/review");
const { listReviews, getReview, reviewsToAnswer } = await import("@/lib/server/admin/reviews");
const { dashboardIndicators } = await import("@/lib/server/admin/dashboard");
const { resolvePeriod } = await import("@/lib/dashboard/period");
const { stayValues } = await import("@/lib/messaging/auto");
const { db } = await import("@/lib/server/db");
const { day } = await import("./helpers");
const { signedInMember } = await import("./staff");

type Authorized = import("@/lib/server/authz").Authorized;
interface Member {
  headers: Headers;
  actor: Authorized;
}

const TAG = `R${Date.now()}`;
const CODE = `HMR${String(Date.now()).slice(-7)}`;
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
let orgA: string;
let orgB: string;
let admin: Member;
let otherAdmin: Member;
let homeA: string;
let homeB: string;
let past: string;
let coming: string;
let tokenPast: string;
let tokenComing: string;
const refused = new Map<string, Headers>();
/** Dates chosen around today, so that nothing depends on the month the suite runs in. */
const around = () => resolvePeriod({ periode: "personnalisee", du: day(-40), au: day(5) }, day(0));

const as = (h: Headers) => {
  ctx.headers = h;
};
function form(values: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.append(k, v);
  return f;
}
async function member(role: Role, organizationId: string | null, twoFactor = true): Promise<Member> {
  const m = await signedInMember({ role, organizationId, twoFactor, name: `${role} ${TAG}` });
  return { headers: m.headers, actor: { user: { id: m.user.id, name: m.user.name, email: m.user.email, role, twoFactorEnabled: twoFactor }, organizationId: organizationId ?? "" } };
}
async function setupOrg(name: string) {
  const id = (await db.organization.create({ data: { name: `${name} ${TAG}`, slug: `${name.toLowerCase()}-${TAG.toLowerCase()}` } })).id;
  const owner = await db.user.create({ data: { name: `Owner ${TAG}`, email: `owner-${name.toLowerCase()}-${TAG.toLowerCase()}@test.sigma.test`, role: "OWNER", organizationId: id } });
  const place = await db.place.findFirstOrThrow({ where: { slug: "medina" } });
  const home = await db.listing.create({ data: { title: `Riad avis ${name} ${TAG}`, description: "x", organizationId: id, placeId: place.id, ownerId: owner.id, address: `Derb ${TAG}`, lat: 31.63, lng: -7.99, maxGuests: 4, minNights: 1, priceCents: 90_000 } });
  return { id, home: home.id };
}
const booking = (organizationId: string, listingId: string, from: number, to: number, extra: Record<string, unknown> = {}) =>
  db.booking.create({ data: { organizationId, listingId, source: "AIRBNB", guestName: "Lucía Fernández", checkIn: utc(day(from)), checkOut: utc(day(to)), adults: 2, ...extra }, select: { id: true } }).then((b) => b.id);

beforeAll(async () => {
  const a = await setupOrg("AvisA");
  const b = await setupOrg("AvisB");
  orgA = a.id;
  orgB = b.id;
  homeA = a.home;
  homeB = b.home;
  admin = await member("ADMIN", orgA);
  otherAdmin = await member("ADMIN", orgB);
  refused.set("anonymous", new Headers());
  refused.set("guest", (await member("GUEST", null, false)).headers);
  refused.set("owner", (await member("OWNER", orgA, false)).headers);
  refused.set("agent", (await member("AGENT", orgA)).headers);
  refused.set("admin without 2FA", (await member("ADMIN", orgA, false)).headers);
  past = await booking(orgA, homeA, -5, -3, { externalRef: CODE, guestLocale: "es" });
  coming = await booking(orgA, homeA, 30, 33, { externalRef: `${CODE}X` });
  tokenPast = (await issueGuideLink(admin.actor, past)).token;
  tokenComing = (await issueGuideLink(admin.actor, coming)).token;
});

beforeEach(() => {
  as(admin.headers);
  guideLookupLimiter.reset();
  guideReviewClientLimiter.reset();
  guideReviewStayLimiter.reset();
});

afterAll(async () => {
  const orgs = [orgA, orgB];
  await db.review.deleteMany({ where: { organizationId: { in: orgs } } });
  await db.booking.deleteMany({ where: { organizationId: { in: orgs } } });
  await db.listing.deleteMany({ where: { organizationId: { in: orgs } } });
});

const guest = (token: string, values: Record<string, string>) => {
  as(new Headers());
  return submitGuideReviewAction(token, {}, form(values));
};

describe("the guest's review from the guide", () => {
  it("is closed before the departure, then a rating and a comment once, in the guide's language", async () => {
    expect(await guest(tokenComing, { lang: "en", rating: "5" })).toMatchObject({ error: "You can leave a review after your departure." });
    expect((await getGuestGuide(tokenComing))!.review).toEqual({ open: false, mine: null });
    const g = (await getGuestGuide(tokenPast))!;
    expect(g.locale).toBe("es");
    expect(g.review).toEqual({ open: true, mine: null });
    expect(await guest(tokenPast, { lang: "es", rating: "9", comment: "x" })).toMatchObject({ error: "Revise los campos indicados.", fieldErrors: { rating: "Elija una nota de 1 a 5." } });
    expect(await guest(tokenPast, { lang: "es", rating: "4", comment: "Muy bonito, un poco de ruido." })).toEqual({ ok: true, message: "¡Gracias por su opinión!" });
    expect(await guest(tokenPast, { lang: "es", rating: "5" })).toMatchObject({ error: "Ya ha dado su opinión sobre esta estancia. ¡Gracias!" });
    expect(await guest("x".repeat(43), { lang: "fr", rating: "5" })).toMatchObject({ error: "Ce lien ne permet plus de donner un avis." });
    const r = await db.review.findFirstOrThrow({ where: { bookingId: past, source: "GUIDE" } });
    expect(r).toMatchObject({ organizationId: orgA, listingId: homeA, rating: 4, body: "Muy bonito, un poco de ruido.", locale: "es", authorId: null, reply: null });
    // Internal: the listing's public rating doesn't count it.
    expect(await db.listing.findUniqueOrThrow({ where: { id: homeA }, select: { reviewCount: true, ratingAvg: true } })).toEqual({ reviewCount: 0, ratingAvg: null });
    const audit = await db.auditLog.findFirstOrThrow({ where: { targetId: r.id, action: "review.submitted" } });
    expect(audit).toMatchObject({ actorId: null, details: { bookingId: past, source: "GUIDE", rating: 4 } });
    expect(JSON.stringify(audit)).not.toContain("ruido");
    expect((await getGuestGuide(tokenPast))!.review.mine).toMatchObject({ rating: 4, body: "Muy bonito, un poco de ruido.", reply: null });
  });

  it("the J+1 message's {lien_avis} opens the guide's review section", async () => {
    const v = await db.$transaction((tx) => stayValues(tx, past));
    expect(v.values.lien_avis).toBe(`http://localhost:3100/guide/${tokenPast}?lang=es#avis`);
  });
});

describe("the team", () => {
  it("replies from a template (the guest sees it), types a platform's review linked to its stay, deletes only typed ones", async () => {
    const guideReview = (await listReviews(admin.actor, { source: "GUIDE" })).items[0];
    expect(guideReview).toMatchObject({ source: "GUIDE", firstName: "Lucía", booking: { id: past }, typed: false });
    expect(await reviewsToAnswer(orgA)).toBe(1);
    expect(await act.replyReviewAction(guideReview.id, {}, form({ reply: "  " }))).toMatchObject({ error: expect.stringContaining("écrivez un texte") });
    expect(await act.replyReviewAction(guideReview.id, {}, form({ reply: "¡Gracias Lucía! Revisaremos el ruido." }))).toEqual({ message: "Réponse enregistrée." });
    expect((await getGuestGuide(tokenPast))!.review.mine).toMatchObject({ reply: "¡Gracias Lucía! Revisaremos el ruido." });
    expect(await reviewsToAnswer(orgA)).toBe(0);
    expect(await act.deleteReviewAction(guideReview.id)).toEqual({ error: "Seuls les avis saisis à la main peuvent être supprimés." });

    const today = day(0);
    const typed = { source: "AIRBNB", listingId: homeA, rating: "5", date: today, body: "Precioso riad", reviewerName: "Lucía", platformRef: CODE.toLowerCase(), locale: "es" };
    expect(await act.addPlatformReviewAction({}, form({ ...typed, platformRef: "HMNOPE000" }))).toMatchObject({ error: expect.stringContaining("Aucune réservation") });
    expect(await act.addPlatformReviewAction({}, form({ ...typed, date: day(2) }))).toMatchObject({ fieldErrors: { date: expect.stringContaining("futur") } });
    expect(await act.addPlatformReviewAction({}, form(typed))).toMatchObject({ message: "Avis enregistré.", saved: 1 });
    expect(await act.addPlatformReviewAction({}, form(typed))).toMatchObject({ error: "Un avis de cette plateforme est déjà saisi pour ce séjour." });
    const airbnb = (await listReviews(admin.actor, { source: "AIRBNB" })).items[0];
    expect(airbnb).toMatchObject({ rating: 5, booking: { id: past }, authorName: "Lucía", typed: true, locale: "es" });
    expect(await act.replyReviewAction(airbnb.id, {}, form({ reply: "Gracias" }))).toEqual({ message: "Réponse enregistrée." });

    // The dashboard: every source of the period.
    const k = await dashboardIndicators(orgA, around());
    expect(k.reviews.bySource.map((s) => [s.source, s.count])).toEqual(expect.arrayContaining([["AIRBNB", 1]]));
    expect(k.reviews.allTime.count).toBe(2);
    expect(k.reviews.toAnswer).toBe(0);

    expect(await act.deleteReviewAction(airbnb.id)).toEqual({ message: "Avis supprimé." });
    expect(await db.review.count({ where: { id: airbnb.id } })).toBe(0);
  });
});

describe("who may do what", () => {
  it("refuses anonymous visitors, guests, owners, agents and an associé without double authentification", async () => {
    const r = await db.review.findFirstOrThrow({ where: { organizationId: orgA } });
    for (const [who, headers] of refused) {
      as(headers);
      const results = [
        await act.addPlatformReviewAction({}, form({ source: "AIRBNB", listingId: homeA, rating: "1", date: day(0) })),
        await act.replyReviewAction(r.id, {}, form({ reply: "Pirate" })),
        await act.deleteReviewAction(r.id),
      ];
      for (const x of results) expect(x.error, who).toMatch(/Connectez-vous|Accès refusé|double authentification/);
    }
    expect(await db.review.count({ where: { organizationId: orgA } })).toBe(1);
    expect((await db.review.findUniqueOrThrow({ where: { id: r.id } })).reply).not.toBe("Pirate");
  });

  it("another organization's associé finds none of them and can't type a review on its homes", async () => {
    as(otherAdmin.headers);
    const r = await db.review.findFirstOrThrow({ where: { organizationId: orgA } });
    expect((await listReviews(otherAdmin.actor)).items).toEqual([]);
    expect(await getReview(otherAdmin.actor, r.id)).toBeNull();
    expect(await act.replyReviewAction(r.id, {}, form({ reply: "x" }))).toMatchObject({ error: "Avis introuvable." });
    expect(await act.deleteReviewAction(r.id)).toMatchObject({ error: "Avis introuvable." });
    expect(await act.addPlatformReviewAction({}, form({ source: "AIRBNB", listingId: homeA, rating: "1", date: day(0) }))).toMatchObject({ error: "Bien introuvable." });
    // Its own home: fine; the code of another organization's stay isn't found.
    expect(await act.addPlatformReviewAction({}, form({ source: "AIRBNB", listingId: homeB, rating: "4", date: day(0), platformRef: CODE }))).toMatchObject({ error: expect.stringContaining("Aucune réservation") });
    expect(await act.addPlatformReviewAction({}, form({ source: "BOOKING", listingId: homeB, rating: "4", date: day(0) }))).toMatchObject({ message: "Avis enregistré." });
    expect((await dashboardIndicators(orgA, around())).reviews.allTime.count).toBe(1);
  });
});
