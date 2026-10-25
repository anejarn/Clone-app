import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/generated/prisma/enums";

/**
 * The internal list of guests with a problem (Lot 9c) through the real server actions and functions: an entry made
 * from a stay (encrypted note, keyed hashes (HMAC) of the e-mail and phone — older salted SHA-256 rows still found and rewritten, audit without personal data), recognised on a new
 * booking (same phone typed differently) and on the dashboard's coming arrivals, the right to erasure by e-mail or
 * phone, the retention setting and the worker's purge, and who may do what: anonymous visitors, guests, owners, agents
 * and an associé without double authentification are refused; another organization's associé finds nothing and its
 * keys never match ours; the guest's guide never shows anything of it.
 *
 * Rows: two organizations of this file; stays written in the database. Removed at the end.
 */
const ctx = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => ctx.headers,
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), updateTag: vi.fn(), refresh: vi.fn() }));

const act = await import("@/app/admin/voyageurs-signales/actions");
const { flaggedArrivals, listGuestFlags, matchesForBooking, purgeGuestFlags } = await import("@/lib/server/admin/guest-flags");
const { canSeeGuestFlags } = await import("@/lib/admin/sections");
const { DAILY_JOBS } = await import("@/lib/server/jobs/worker");
const { issueGuideLink } = await import("@/lib/server/guide/admin");
const { getGuestGuide } = await import("@/lib/server/guide/guest");
const { db } = await import("@/lib/server/db");
const { guestFlagKeys } = await import("@/lib/secrets/guest-flags");
const { day } = await import("./helpers");
const { signedInMember } = await import("./staff");

type Authorized = import("@/lib/server/authz").Authorized;
interface Member {
  headers: Headers;
  actor: Authorized;
}

const TAG = `G${Date.now()}`;
const EMAIL = `nuit-blanche-${TAG.toLowerCase()}@example.test`;
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
let orgA: string;
let orgB: string;
let admin: Member;
let otherAdmin: Member;
let homeA: string;
let homeB: string;
let past: string;
let again: string;
let stranger: string;
let otherOrgSameGuest: string;
const refused = new Map<string, Headers>();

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
  const home = await db.listing.create({ data: { title: `Riad liste ${name} ${TAG}`, description: "x", organizationId: id, placeId: place.id, ownerId: owner.id, address: `Derb ${TAG}`, lat: 31.63, lng: -7.99, maxGuests: 4, minNights: 1, priceCents: 90_000 } });
  return { id, home: home.id };
}
const booking = (organizationId: string, listingId: string, from: number, to: number, contact: { guestEmail?: string | null; guestPhone?: string | null }) =>
  db.booking.create({ data: { organizationId, listingId, source: "DIRECT", guestName: "Nuit Blanche", checkIn: utc(day(from)), checkOut: utc(day(to)), adults: 2, nightlyCents: 90_000, cleaningFeeCents: 0, serviceFeeCents: 0, totalCents: (to - from) * 90_000, ...contact }, select: { id: true } }).then((b) => b.id);

const entry = (over: Record<string, string> = {}) => ({ category: "NOISE_PARTY", note: "Fête de 20 personnes le samedi, plainte des voisins.", incidentDate: day(-6), factual: "on", ...over });

beforeAll(async () => {
  const a = await setupOrg("ListeA");
  const b = await setupOrg("ListeB");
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
  past = await booking(orgA, homeA, -8, -5, { guestEmail: EMAIL, guestPhone: "+33 6 12 34 56 78" });
  // The same guest books again, the phone typed another way and no e-mail; and a stranger.
  again = await booking(orgA, homeA, 10, 12, { guestEmail: null, guestPhone: "+33612345678" });
  stranger = await booking(orgA, homeA, 20, 22, { guestEmail: `autre-${TAG.toLowerCase()}@example.test`, guestPhone: "+33 7 00 00 00 00" });
  // The same guest in another organization.
  otherOrgSameGuest = await booking(orgB, homeB, 10, 12, { guestEmail: EMAIL, guestPhone: "+33 6 12 34 56 78" });
});

beforeEach(() => as(admin.headers));

afterAll(async () => {
  const orgs = [orgA, orgB];
  await db.guestFlag.deleteMany({ where: { organizationId: { in: orgs } } });
  await db.booking.deleteMany({ where: { organizationId: { in: orgs } } });
  await db.listing.deleteMany({ where: { organizationId: { in: orgs } } });
});

describe("an entry", () => {
  it("is made from a stay: category, factual note encrypted, keys of the e-mail and phone; audited without personal data", async () => {
    expect(await act.createGuestFlagAction(past, {}, form(entry({ factual: "" })))).toMatchObject({ fieldErrors: { factual: expect.any(String) } });
    expect(await act.createGuestFlagAction(past, {}, form(entry({ incidentDate: day(-9) })))).toMatchObject({ error: "Date du fait : au plus tôt l'arrivée du séjour." });
    expect(await act.createGuestFlagAction(past, {}, form(entry()))).toMatchObject({ message: "Voyageur inscrit sur la liste interne." });
    const raw = await db.guestFlag.findFirstOrThrow({ where: { organizationId: orgA, bookingId: past } });
    expect(raw.noteEnc).toMatch(/^v1\./);
    expect(raw.emailKey).toMatch(/^email:[0-9a-f]{64}$/);
    expect(raw.phoneKey).toMatch(/^phone:[0-9a-f]{64}$/);
    expect(JSON.stringify(raw)).not.toMatch(/Fête|nuit-blanche|612345678/);
    await expect(db.$executeRaw`UPDATE "guest_flags" SET "noteEnc" = 'en clair' WHERE "id" = ${raw.id}`).rejects.toThrow(/guest_flags_note_check/);
    const audit = await db.auditLog.findFirstOrThrow({ where: { targetId: raw.id, action: "guest_flag.created" } });
    expect(audit.details).toEqual({ bookingId: past, keys: ["email", "phone"] });
    expect(JSON.stringify(audit)).not.toMatch(/Fête|nuit-blanche|612345678|NOISE/);
    expect((await listGuestFlags(admin.actor))[0]).toMatchObject({ category: "NOISE_PARTY", note: "Fête de 20 personnes le samedi, plainte des voisins.", booking: { id: past }, authorName: `ADMIN ${TAG}` });
  });

  it("a stay without e-mail nor phone can't be listed (the guest couldn't be recognised); an owner block neither", async () => {
    const anon = await booking(orgA, homeA, 40, 42, {});
    expect(await act.createGuestFlagAction(anon, {}, form(entry({ incidentDate: day(0) })))).toMatchObject({ error: expect.stringContaining("ni e-mail ni téléphone") });
    await db.booking.delete({ where: { id: anon } });
  });

  it("recognises the guest's new booking (same phone typed differently) on its page and on the dashboard, not a stranger's", async () => {
    expect((await matchesForBooking(admin.actor, again)).map((f) => f.category)).toEqual(["NOISE_PARTY"]);
    expect(await matchesForBooking(admin.actor, stranger)).toEqual([]);
    const arrivals = await flaggedArrivals(orgA, utc(day(0)));
    expect(arrivals.map((a) => a.bookingId)).toEqual([again]);
    // The flagged stay itself is in the past; and only associés see it at all.
    expect(canSeeGuestFlags("ADMIN")).toBe(true);
    for (const role of ["AGENT", "OWNER", "GUEST"] as const) expect(canSeeGuestFlags(role)).toBe(false);
  });

  it("never reaches the guest's guide", async () => {
    const { token } = await issueGuideLink(admin.actor, again);
    expect(JSON.stringify(await getGuestGuide(token))).not.toMatch(/Fête|voisins|NOISE_PARTY|flag/i);
  });
});

describe("other organizations", () => {
  it("find nothing, can't act on it, and their keys of the same guest never match ours", async () => {
    as(otherAdmin.headers);
    const flag = await db.guestFlag.findFirstOrThrow({ where: { organizationId: orgA } });
    expect(await listGuestFlags(otherAdmin.actor)).toEqual([]);
    expect(await matchesForBooking(otherAdmin.actor, otherOrgSameGuest)).toEqual([]);
    expect(await matchesForBooking(otherAdmin.actor, again)).toEqual([]);
    expect(await flaggedArrivals(orgB, utc(day(0)))).toEqual([]);
    expect(await act.createGuestFlagAction(past, {}, form(entry()))).toEqual({ error: "Réservation introuvable.", values: expect.any(Object) });
    expect(await act.deleteGuestFlagAction(flag.id)).toEqual({ error: "Inscription introuvable." });
    expect(await act.eraseGuestFlagsAction({}, form({ email: EMAIL }))).toEqual({ message: "Aucune inscription pour ce voyageur." });
    expect(await db.guestFlag.count({ where: { id: flag.id } })).toBe(1);
    // Its own entry on the same guest (a past stay of its own): another key, and it stays its own.
    const otherPast = await booking(orgB, homeB, -8, -5, { guestEmail: EMAIL, guestPhone: "+33 6 12 34 56 78" });
    expect(await act.createGuestFlagAction(otherPast, {}, form(entry()))).toMatchObject({ message: expect.any(String) });
    const theirs = await db.guestFlag.findFirstOrThrow({ where: { organizationId: orgB } });
    expect(theirs.emailKey).not.toBe(flag.emailKey);
    expect(theirs.phoneKey).not.toBe(flag.phoneKey);
    expect((await matchesForBooking(otherAdmin.actor, otherOrgSameGuest)).map((f) => f.id)).toEqual([theirs.id]);
    expect((await matchesForBooking(admin.actor, again)).map((f) => f.id)).toEqual([flag.id]);
  });
});

describe("who may do what", () => {
  it("refuses anonymous visitors, guests, owners, agents and an associé without double authentification", async () => {
    const flag = await db.guestFlag.findFirstOrThrow({ where: { organizationId: orgA } });
    for (const [who, headers] of refused) {
      as(headers);
      const results = [
        await act.createGuestFlagAction(again, {}, form(entry({ incidentDate: day(0) }))),
        await act.deleteGuestFlagAction(flag.id),
        await act.eraseGuestFlagsAction({}, form({ email: EMAIL })),
        await act.setGuestFlagRetentionAction({}, form({ days: "30" })),
      ];
      for (const r of results) expect(r.error, who).toMatch(/Connectez-vous|Accès refusé|double authentification/);
    }
    expect(await db.guestFlag.count({ where: { organizationId: orgA } })).toBe(1);
    expect(await db.organization.findUniqueOrThrow({ where: { id: orgA }, select: { guestFlagRetentionDays: true } })).toEqual({ guestFlagRetentionDays: 730 });
  });
});

describe("erasure and retention", () => {
  it("the retention setting (30 to 3 650 days) and the worker's daily purge, by the incident's date", async () => {
    expect(DAILY_JOBS.map((j) => j.name)).toContain("guest-flags-purge");
    expect(await act.setGuestFlagRetentionAction({}, form({ days: "29" }))).toMatchObject({ error: expect.stringContaining("entre 30 et 3650") });
    expect(await act.setGuestFlagRetentionAction({}, form({ days: "30" }))).toEqual({ message: "Durée de conservation enregistrée." });
    const flag = await db.guestFlag.findFirstOrThrow({ where: { organizationId: orgA } });
    expect((await purgeGuestFlags({ today: utc(day(20)) })).deleted).toBe(0);
    const r = await purgeGuestFlags({ today: utc(day(30)) });
    expect(r.deleted).toBeGreaterThanOrEqual(1);
    // Each organization its own delay: the other one keeps its entry (730 days).
    expect(await db.guestFlag.count({ where: { organizationId: orgB } })).toBe(1);
    expect(await db.guestFlag.count({ where: { id: flag.id } })).toBe(0);
    const audit = await db.auditLog.findFirstOrThrow({ where: { organizationId: orgA, action: "guest_flag.purged" } });
    expect(audit).toMatchObject({ actorId: null, details: { deleted: 1, retentionDays: 30 } });
    expect(await act.setGuestFlagRetentionAction({}, form({ days: "730" }))).toEqual({ message: "Durée de conservation enregistrée." });
  });

  it("the right to erasure: every entry matching the e-mail or the phone typed, which is not kept", async () => {
    expect(await act.createGuestFlagAction(past, {}, form(entry()))).toMatchObject({ message: expect.any(String) });
    expect(await act.eraseGuestFlagsAction({}, form({}))).toEqual({ error: "Indiquez l'e-mail ou le téléphone du voyageur." });
    // The number in another form (E.164: « +33 (0)6… » is « +33 6… »), or the e-mail in capitals.
    expect(await act.eraseGuestFlagsAction({}, form({ phone: "0044 7700 900000" }))).toEqual({ message: "Aucune inscription pour ce voyageur." });
    expect(await act.eraseGuestFlagsAction({}, form({ phone: "+33 (0)6 12 34 56 78" }))).toEqual({ message: "1 inscription(s) effacée(s)." });
    expect(await act.createGuestFlagAction(past, {}, form(entry()))).toMatchObject({ message: expect.any(String) });
    expect(await act.eraseGuestFlagsAction({}, form({ email: EMAIL.toUpperCase() }))).toEqual({ message: "1 inscription(s) effacée(s)." });
    expect(await db.guestFlag.count({ where: { organizationId: orgA } })).toBe(0);
    const audit = await db.auditLog.findFirstOrThrow({ where: { organizationId: orgA, action: "guest_flag.erasure_request" }, orderBy: { createdAt: "desc" } });
    expect(audit.details).toEqual({ deleted: 1, by: ["email"] });
    expect(JSON.stringify(audit)).not.toContain("nuit-blanche");
  });
});

describe("entries written before the keyed hashes (salted SHA-256 of the first version)", () => {
  const legacy = (organizationId: string, kind: "email" | "phone", v: string) => `${kind}:${createHash("sha256").update(`sigma:guest-flag:${kind}:org=${organizationId}:`).update(v).digest("hex")}`;
  const legacyFlag = (bookingId: string | null, keys: { emailKey?: string | null; phoneKey?: string | null }) =>
    db.guestFlag.create({ data: { organizationId: orgA, bookingId, category: "NOISE_PARTY", noteEnc: "v1.00000000.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA.AAAA", incidentDate: utc(day(-6)), authorId: admin.actor.user.id, ...keys }, select: { id: true } }).then((f) => f.id);

  it("still match a new booking (the phone typed another way), and are rewritten with the current key on match", async () => {
    // Flagged with « +212 6 98 76 54 32 » (old key: its digits), the guest books again as « 06 98 76 54 32 ».
    const id = await legacyFlag(null, { phoneKey: legacy(orgA, "phone", "212698765432"), emailKey: legacy(orgA, "email", `vieux-${TAG.toLowerCase()}@example.test`) });
    const back = await booking(orgA, homeA, 30, 32, { guestPhone: "06 98 76 54 32" });
    expect((await matchesForBooking(admin.actor, back)).map((f) => f.id)).toEqual([id]);
    const row = await db.guestFlag.findUniqueOrThrow({ where: { id } });
    expect(row.phoneKey).toBe(guestFlagKeys({ phone: "+212698765432" }, orgA).phoneKey);
    // The e-mail key didn't match anything here: left as it is (rewritten when it matches).
    expect(row.emailKey).toBe(legacy(orgA, "email", `vieux-${TAG.toLowerCase()}@example.test`));
    expect((await matchesForBooking(admin.actor, back)).map((f) => f.id)).toEqual([id]);
    // Never another organization's.
    expect(await matchesForBooking(otherAdmin.actor, back)).toEqual([]);
    // The dashboard too, and the right to erasure finds the old e-mail key.
    const soon = await booking(orgA, homeA, 33, 35, { guestEmail: `Vieux-${TAG}@example.test` });
    expect((await flaggedArrivals(orgA, utc(day(0)))).map((a) => a.bookingId)).toEqual(expect.arrayContaining([back, soon]));
    expect((await db.guestFlag.findUniqueOrThrow({ where: { id } })).emailKey).toBe(guestFlagKeys({ email: `vieux-${TAG.toLowerCase()}@example.test` }, orgA).emailKey);
    const other = await legacyFlag(null, { emailKey: legacy(orgA, "email", `efface-${TAG.toLowerCase()}@example.test`) });
    as(admin.headers);
    expect(await act.eraseGuestFlagsAction({}, form({ email: `efface-${TAG.toLowerCase()}@example.test` }))).toEqual({ message: "1 inscription(s) effacée(s)." });
    expect(await db.guestFlag.count({ where: { id: other } })).toBe(0);
    await db.guestFlag.deleteMany({ where: { id } });
  });
});
