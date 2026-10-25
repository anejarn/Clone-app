import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/generated/prisma/enums";

/**
 * Online check-in before arrival (Lot 9a) through the real server actions and functions: the guest (no account, the
 * guide link's token) types the Lot 5 fiches, photographs the documents, signs the house rules and gives an arrival
 * time; wrong, revoked, closed or validated links write nothing; a guest only reaches their own stay's own fiches;
 * what the database and the file store hold (ciphertext only, the database refusing clear text); the team's view and
 * validation (associés, the check-in's agent; never another organization), and that nothing the guest typed is
 * declared, exported or used to close the taxe de séjour before that validation; the audit (no personal data, never
 * the token); the purge; the arrival time on the welcome task. Every row is on homes and organizations this file
 * creates, deleted at the end; bookings from day 300 on, or around today on this file's own homes (check-in tasks).
 */
const ctx = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => ctx.headers,
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), updateTag: vi.fn(), refresh: vi.fn() }));

const guestAct = await import("@/app/guide/[token]/enregistrement/actions");
const teamAct = await import("@/app/admin/declarations/actions");
const { GET: exportRoute } = await import("@/app/api/admin/declarations/export/route");
const { createStaffEntry, cancelStaffBooking } = await import("@/lib/server/admin/bookings");
const { parseEntryForm } = await import("@/lib/admin/booking-form");
const { issueGuideLink } = await import("@/lib/server/guide/admin");
const { getGuestGuide } = await import("@/lib/server/guide/guest");
const guest = await import("@/lib/server/checkin/guest");
const { stayCheckin, validateCheckin, checkinsToReview, checkinSummary } = await import("@/lib/server/checkin/team");
const { saveTraveler, setDeclared, travelersForCapture, capturesToday } = await import("@/lib/server/declarations/travelers");
const { setTaxClosed, getBookingTax } = await import("@/lib/server/declarations/tax");
const { purgeIdentities } = await import("@/lib/server/declarations/purge");
const { getTask } = await import("@/lib/server/operations/tasks");
const { stayValues } = await import("@/lib/messaging/auto");
const { addDays, isoDay } = await import("@/lib/admin/calendar");
const { db } = await import("@/lib/server/db");
const { LocalStorage } = await import("@/lib/storage/local");
const { setFileStorage } = await import("@/lib/storage");
const { day, sigmaOrgId } = await import("./helpers");
const { signedInMember } = await import("./staff");

type Authorized = import("@/lib/server/authz").Authorized;

const sigma = await sigmaOrgId();
const TOKEN = `C${Date.now()}`;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const PDF = Buffer.from("%PDF-1.4\n%fake\n", "utf8");
const LAST = `ONLINENOM${TOKEN.slice(-6)}`;
const DOC = `ONL${TOKEN.slice(-6)}`;
const SIGNER = `Signataire ${TOKEN}`;
const RULES = "Pas de fête après 22 h\nNe pas fumer à l'intérieur";
const IP = "198.51.100.23";

interface Member {
  headers: Headers;
  actor: Authorized;
  id: string;
}

let storeDir: string;
let admin: Member;
let agent: Member;
let otherAdmin: Member;
let otherOrg: string;
let home: string;
let otherHome: string;
const createdUsers: string[] = [];
const ownListings: string[] = [];
const orgs: string[] = [];

const as = (h: Headers) => {
  ctx.headers = h;
};
/** A guest's browser: no session, an address, a user agent. */
const guestHeaders = (ip = IP) => new Headers({ "x-forwarded-for": ip, "user-agent": "Mozilla/5.0 (Linux; Android 14) e2e" });
function form(values: Record<string, string>, file?: Buffer, name = "piece.png", type = "image/png") {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.append(k, v);
  if (file) f.set("document", new File([new Uint8Array(file)], name, { type }));
  return f;
}
const adultValues = (firstName: string, extra: Record<string, string> = {}) => ({
  lang: "es",
  lastName: LAST,
  firstName,
  sex: "F",
  birthDate: "1990-04-05",
  nationality: "ES",
  documentType: "PASSPORT",
  documentNumber: `${DOC}${firstName.slice(0, 1).toUpperCase()}`,
  residenceCountry: "ES",
  ...extra,
});
const gctx = (extra: Partial<import("@/lib/server/checkin/guest").GuestContext> = {}) => ({ locale: "es" as const, ...extra });

async function member(role: Role, organizationId: string | null, twoFactor = true): Promise<Member> {
  const m = await signedInMember({ role, organizationId, twoFactor, name: `${role} ${TOKEN}` });
  createdUsers.push(m.user.id);
  const actor: Authorized = { user: { id: m.user.id, name: m.user.name, email: m.user.email, role, twoFactorEnabled: twoFactor }, organizationId: organizationId ?? "" };
  return { headers: m.headers, actor, id: m.user.id };
}

async function makeOrg(prefix: string) {
  const id = (await db.organization.create({ data: { name: `${prefix} ${TOKEN}`, slug: `${prefix}-${TOKEN.toLowerCase()}` } })).id;
  orgs.push(id);
  return id;
}

async function makeHome(organizationId: string, title: string) {
  const owner = await db.user.create({ data: { name: `Owner ${TOKEN}`, email: `owner-${title.replace(/\W/g, "").toLowerCase()}-${TOKEN.toLowerCase()}@test.sigma.test`, role: "OWNER", organizationId } });
  createdUsers.push(owner.id);
  const place = await db.place.findFirstOrThrow({ where: { slug: "medina" } });
  const l = await db.listing.create({
    data: { title: `${title} ${TOKEN}`, description: "x", organizationId, placeId: place.id, ownerId: owner.id, address: `Derb ${TOKEN}`, houseRules: RULES, lat: 31.63, lng: -7.99, maxGuests: 6, minNights: 1, priceCents: 90_000 },
  });
  ownListings.push(l.id);
  return l.id;
}

async function stay(actor: Authorized, listingId: string, checkIn: string, checkOut: string, adults = 2, children = 0) {
  const entry = parseEntryForm("directe", { listingId, checkIn, checkOut, adults: String(adults), children: String(children), note: "", guestName: `Client ${TOKEN}`, guestPhone: "+34600000000", channel: "PHONE", nightly: "", cleaning: "" });
  if (!entry.ok) throw new Error(JSON.stringify(entry.fieldErrors));
  return (await createStaffEntry(actor, entry.entry)).id;
}

/** A stay with its guide link; the token. */
async function linkedStay(listingId: string, checkIn: string, checkOut: string, adults = 2, children = 0, actor = admin.actor) {
  const bookingId = await stay(actor, listingId, checkIn, checkOut, adults, children);
  const { token } = await issueGuideLink(actor, bookingId);
  return { bookingId, token };
}

const md = (n: number) => isoDay(addDays(capturesToday(), n));

beforeAll(async () => {
  storeDir = await mkdtemp(join(tmpdir(), "sigma-checkin-"));
  setFileStorage(new LocalStorage(storeDir));
  admin = await member("ADMIN", sigma);
  agent = await member("AGENT", sigma);
  home = await makeHome(sigma, "Riad enregistrement");
  otherOrg = await makeOrg("checkin-other");
  otherHome = await makeHome(otherOrg, "Autre riad");
  otherAdmin = await member("ADMIN", otherOrg);
});

beforeEach(() => {
  as(guestHeaders());
  guest.checkinClientLimiter.reset();
  guest.checkinStayLimiter.reset();
  guest.checkinUploadLimiter.reset();
});

afterAll(async () => {
  const bookingIds = (await db.booking.findMany({ where: { listingId: { in: ownListings } }, select: { id: true } })).map((b) => b.id);
  await db.auditLog.deleteMany({
    where: { OR: [{ targetId: { in: [...ownListings, ...bookingIds, ...createdUsers] } }, { actorId: { in: createdUsers } }, { organizationId: { in: orgs } }] },
  });
  await db.identityPurge.deleteMany({ where: { OR: [{ organizationId: { in: orgs } }, { bookingId: { in: bookingIds } }] } });
  await db.booking.deleteMany({ where: { listingId: { in: ownListings } } });
  await db.listing.deleteMany({ where: { id: { in: ownListings } } });
  await db.checklistTemplate.deleteMany({ where: { organizationId: { in: orgs } } });
  await db.user.deleteMany({ where: { OR: [{ organizationId: { in: orgs } }, { id: { in: createdUsers } }] } });
  await db.organization.deleteMany({ where: { id: { in: orgs } } });
  setFileStorage(undefined);
  await rm(storeDir, { recursive: true, force: true });
});

describe("the guest's online check-in", () => {
  it("records the fiches (encrypted, with an encrypted photo), signs the house rules and sends it; the team sees « reçu »", async () => {
    const { bookingId, token } = await linkedStay(home, day(300), day(304), 2, 1);
    let page = await guest.getGuestCheckin(token, { lang: "es" });
    expect(page).toMatchObject({ locale: "es", phase: "OPEN", status: "NOT_STARTED", counts: { expected: 3, adultsExpected: 2, recorded: 0 }, rules: { lines: RULES.split("\n") } });
    expect(page!.closesOn).toBe(day(300).split("-").reverse().join("/"));
    // The guide shows the check-in section.
    expect((await getGuestGuide(token))!.checkin).toMatchObject({ status: "NOT_STARTED", phase: "OPEN" });

    const a = await guestAct.saveFicheAction(token, null, {}, form(adultValues("Ana"), PNG));
    expect(a).toMatchObject({ ok: true, message: "Viajero guardado." });
    page = await guest.getGuestCheckin(token);
    const ana = page!.fiches[0];
    expect(page).toMatchObject({ status: "IN_PROGRESS", counts: { recorded: 1 } });
    expect(ana).toMatchObject({ name: `${LAST} Ana`, isMinor: false, documents: [{ id: expect.any(String) }] });
    expect(ana.values).toMatchObject({ documentNumber: `${DOC}A`, nationality: "ES", arrivalDate: day(300), departureDate: day(304) });

    // Errors come back in the guest's language, by field.
    const bad = await guestAct.saveFicheAction(token, null, {}, form({ ...adultValues("Bea"), nationality: "XX", birthDate: "" }));
    expect(bad).toMatchObject({ error: "Revise los campos indicados.", fieldErrors: { nationality: "Elija un país de la lista.", birthDate: "Obligatorio." } });
    // Images only, by content.
    expect(await guestAct.saveFicheAction(token, null, {}, form(adultValues("Bea"), PDF, "piece.pdf", "application/pdf"))).toMatchObject({ error: "Formato no aceptado: foto JPEG, PNG o WebP." });

    // Sending too early: the second adult is missing, the box isn't ticked.
    const early = await guestAct.submitCheckinAction(token, {}, form({ lang: "es", arrivalTime: "18:30", fullName: SIGNER }));
    expect(early.fieldErrors).toMatchObject({ accept: "Marque la casilla para aceptar el reglamento interno." });
    expect(early.error).toContain("Registre a cada adulto previsto en la reserva (2).");

    // Second adult without photo, then the photo; a minor linked to Ana.
    expect(await guestAct.saveFicheAction(token, null, {}, form(adultValues("Bea")))).toMatchObject({ ok: true });
    const bea = (await guest.getGuestCheckin(token))!.fiches.find((f) => f.name.endsWith("Bea"))!;
    expect((await guestAct.submitCheckinAction(token, {}, form({ lang: "es", arrivalTime: "18:30", accept: "on", fullName: SIGNER }))).error).toContain("Añada la foto del documento de identidad de cada adulto.");
    expect(await guestAct.uploadDocumentAction(token, bea.id, form({ lang: "es" }, PNG))).toEqual({ message: "Foto añadida." });
    const minor = await guestAct.saveFicheAction(token, null, {}, form({ ...adultValues("Carla"), birthDate: day(300 - 365 * 8), documentType: "", documentNumber: "", guardianId: ana.id }));
    expect(minor).toMatchObject({ ok: true });
    page = await guest.getGuestCheckin(token);
    expect(page!.counts).toMatchObject({ recorded: 3, adultsRecorded: 2, canAdd: false, problems: [] });
    // Never more fiches than guests booked.
    expect(await guestAct.saveFicheAction(token, null, {}, form(adultValues("Dora")))).toMatchObject({ error: expect.stringContaining("Ya están registrados") });

    const sent = await guestAct.submitCheckinAction(token, {}, form({ lang: "es", arrivalTime: "18:30", accept: "on", fullName: SIGNER }));
    expect(sent).toEqual({ ok: true, message: expect.stringContaining("¡Gracias!") });
    page = await guest.getGuestCheckin(token);
    expect(page).toMatchObject({ status: "SUBMITTED", arrivalTime: "18:30", signed: { date: expect.any(String), time: expect.any(String) } });

    const row = await db.onlineCheckin.findUniqueOrThrow({ where: { bookingId } });
    expect(row).toMatchObject({ arrivalMinutes: 1110, rulesLocale: "fr", rulesText: RULES, rulesHash: expect.stringMatching(/^[0-9a-f]{64}$/), locale: "es" });
    expect(row.signatureEnc).not.toContain(SIGNER);
    // The team sees it received, with the evidence (associés), and the fiches « à vérifier ».
    const team = await stayCheckin(admin.actor, { bookingId });
    expect(team).toMatchObject({ status: "SUBMITTED", arrivalTime: "18:30", pendingFiches: 3, onlineFiches: 3, signature: { rulesUnchanged: true, evidence: { fullName: SIGNER, ipRecorded: true, userAgent: expect.stringContaining("Android") } } });
    expect(await checkinSummary(sigma, bookingId)).toEqual({ status: "SUBMITTED", arrivalTime: "18:30", pendingFiches: 3 });
    expect((await checkinsToReview(sigma)).items.map((i) => i.bookingId)).toContain(bookingId);
    const fiches = await travelersForCapture(admin.actor, { bookingId });
    expect(fiches.travelers.every((t) => t.submittedOnline && t.pendingReview)).toBe(true);
    // The rules changed afterwards: flagged, the signed text kept.
    await db.listing.update({ where: { id: home }, data: { houseRules: `${RULES}\nAnimaux interdits` } });
    expect((await stayCheckin(admin.actor, { bookingId }))!.signature).toMatchObject({ rulesUnchanged: false, rulesText: RULES });
    await db.listing.update({ where: { id: home }, data: { houseRules: RULES } });

    // A change after sending puts it back « en cours ».
    expect(await guestAct.deleteFicheAction(token, (await guest.getGuestCheckin(token))!.fiches.find((f) => f.isMinor)!.id, "es")).toEqual({ message: "Viajero eliminado." });
    expect((await guest.getGuestCheckin(token))!.status).toBe("IN_PROGRESS");
  });

  it("holds only ciphertext in the database and on disk; the database refuses a clear signature", async () => {
    const { bookingId, token } = await linkedStay(home, day(310), day(312), 1);
    await guestAct.saveFicheAction(token, null, {}, form(adultValues("Elsa"), PNG));
    await guestAct.submitCheckinAction(token, {}, form({ lang: "es", arrivalTime: "21:00", accept: "on", fullName: SIGNER }));
    const t = await db.traveler.findFirstOrThrow({ where: { bookingId }, include: { documents: true } });
    expect(t.submittedOnline).toBe(true);
    expect(t.verifiedAt).toBeNull();
    const dump = JSON.stringify(await db.$queryRaw`SELECT t.*, c.* FROM "travelers" t JOIN "online_checkins" c ON c."bookingId" = t."bookingId" WHERE t."bookingId" = ${bookingId}`);
    for (const clear of [LAST, `${DOC}E`, "1990-04-05", SIGNER, IP, "Android"]) expect(dump).not.toContain(clear);
    const file = await readFile(join(storeDir, t.documents[0].storageKey));
    expect(file.subarray(0, 4).toString("ascii")).toBe("SGE1");
    expect(file.includes(PNG.subarray(1, 8))).toBe(false);
    await expect(db.$executeRaw`UPDATE "online_checkins" SET "signatureEnc" = ${SIGNER} WHERE "bookingId" = ${bookingId}`).rejects.toThrow(/online_checkins_check/);
    await expect(db.$executeRaw`UPDATE "online_checkins" SET "arrivalMinutes" = 1440 WHERE "bookingId" = ${bookingId}`).rejects.toThrow(/online_checkins_check/);
    // A guest fiche can't be declared before it's verified, even by hand in the database.
    await expect(db.$executeRaw`UPDATE "travelers" SET "declaredAt" = now(), "declaredById" = 'x' WHERE "id" = ${t.id}`).rejects.toThrow(/travelers_verification_check/);
  });

  it("wrong, malformed, revoked and cancelled links write nothing; closed after the arrival day", async () => {
    const { bookingId, token } = await linkedStay(home, day(320), day(322), 1);
    const before = await db.traveler.count({ where: { bookingId } });
    for (const t of ["x", "A".repeat(43), `${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`, 42]) {
      expect(await guest.getGuestCheckin(t)).toBeNull();
      expect(await guest.saveGuestFiche(t, null, adultValues("Faye"), null, gctx())).toEqual({ ok: false, code: "unavailable" });
      expect(await guest.submitGuestCheckin(t, { arrivalTime: "18:00", accept: "on", fullName: SIGNER }, gctx())).toEqual({ ok: false, code: "unavailable" });
    }
    // Past the arrival day (Marrakech): closed, even with a working guide link.
    const after = new Date(`${day(321)}T12:00:00Z`);
    expect((await guest.getGuestCheckin(token, { now: after }))!.phase).toBe("CLOSED");
    expect(await guest.saveGuestFiche(token, null, adultValues("Faye"), null, gctx({ now: after }))).toEqual({ ok: false, code: "closed" });
    // Revoked: the link opens nothing any more.
    await db.guideLink.update({ where: { bookingId }, data: { revokedAt: new Date() } });
    expect(await guest.getGuestCheckin(token)).toBeNull();
    expect(await guest.saveGuestFiche(token, null, adultValues("Faye"), null, gctx())).toEqual({ ok: false, code: "unavailable" });
    // Cancelled.
    const other = await linkedStay(home, day(324), day(326), 1);
    await cancelStaffBooking(admin.actor, other.bookingId);
    expect(await guest.saveGuestFiche(other.token, null, adultValues("Faye"), null, gctx())).toEqual({ ok: false, code: "unavailable" });
    expect(await db.traveler.count({ where: { bookingId: { in: [bookingId, other.bookingId] } } })).toBe(before);
  });

  it("a guest reaches only their own stay's own fiches: not the team's, not another stay's, not another organization's", async () => {
    const mine = await linkedStay(home, day(330), day(333), 2);
    const theirs = await linkedStay(home, day(335), day(337), 2);
    expect(await guestAct.saveFicheAction(theirs.token, null, {}, form(adultValues("Gina"), PNG))).toMatchObject({ ok: true });
    const theirFiche = (await guest.getGuestCheckin(theirs.token))!.fiches[0];
    const theirDoc = theirFiche.documents[0].id;
    // A fiche the team typed: counted, never shown nor editable by the guest.
    const team = await saveTraveler(admin.actor, { bookingId: mine.bookingId }, null, adultValues("Hana"));
    if (!team.ok) throw new Error("team fiche");
    const page = await guest.getGuestCheckin(mine.token);
    expect(page).toMatchObject({ teamFiches: 1, fiches: [], counts: { recorded: 1 } });
    expect(JSON.stringify(page)).not.toContain("Hana");
    for (const id of [team.id, theirFiche.id]) {
      expect(await guest.saveGuestFiche(mine.token, id, adultValues("Ines"), null, gctx())).toEqual({ ok: false, code: "notFound" });
      expect(await guest.deleteGuestFiche(mine.token, id, gctx())).toEqual({ ok: false, code: "notFound" });
      expect(await guest.addGuestDocument(mine.token, id, PNG, gctx())).toEqual({ ok: false, code: "notFound" });
    }
    expect(await guest.deleteGuestDocument(mine.token, theirDoc, gctx())).toEqual({ ok: false, code: "notFound" });
    // Choosing another stay's adult as a minor's guardian.
    expect(await guest.saveGuestFiche(mine.token, null, { ...adultValues("Jade"), birthDate: day(330 - 365 * 5), documentType: "", documentNumber: "", guardianId: theirFiche.id }, null, gctx())).toEqual({
      ok: false,
      code: "form",
      errors: { guardianId: { code: "guardianNotAdult" } },
    });
    expect(await db.traveler.count({ where: { bookingId: theirs.bookingId } })).toBe(1);
    expect(await db.travelerDocument.count({ where: { id: theirDoc } })).toBe(1);

    // Another organization's associé finds neither the check-in nor anything to validate.
    await expect(stayCheckin(otherAdmin.actor, { bookingId: theirs.bookingId })).rejects.toMatchObject({ status: 404 });
    await expect(validateCheckin(otherAdmin.actor, { bookingId: theirs.bookingId })).rejects.toMatchObject({ status: 404 });
    as(otherAdmin.headers);
    expect(await teamAct.validateCheckinAction({ bookingId: theirs.bookingId })).toEqual({ error: "Réservation introuvable." });
    expect((await checkinsToReview(otherOrg)).items.map((i) => i.bookingId)).not.toContain(theirs.bookingId);
    // And the other organization's own guest link only opens its own stay.
    const foreign = await linkedStay(otherHome, day(338), day(340), 1, 0, otherAdmin.actor);
    expect(await guest.saveGuestFiche(foreign.token, theirFiche.id, adultValues("Kim"), null, gctx())).toEqual({ ok: false, code: "notFound" });
    expect(await db.traveler.findUniqueOrThrow({ where: { id: theirFiche.id }, select: { organizationId: true } })).toEqual({ organizationId: sigma });
  });

  it("limits a client's writes and a stay's uploads; a photo over 5 MB is refused before reading", async () => {
    const { token } = await linkedStay(home, day(342), day(344), 1);
    guest.checkinClientLimiter.reset();
    for (let i = 0; i < 40; i++) await guest.saveGuestFiche(token, null, { ...adultValues("Lou"), nationality: "XX" }, null, gctx({ client: "203.0.113.99" }));
    expect(await guest.saveGuestFiche(token, null, adultValues("Lou"), null, gctx({ client: "203.0.113.99" }))).toEqual({ ok: false, code: "rateLimited" });
    // Another client is not blocked.
    expect(await guest.saveGuestFiche(token, null, adultValues("Lou"), null, gctx({ client: "203.0.113.100" }))).toMatchObject({ ok: true });
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(PNG.subarray(0, 8));
    expect(guest.checkGuestDocument(big)).toEqual({ ok: false, code: "documentSize" });
    expect(await guestAct.saveFicheAction(token, null, {}, form(adultValues("Mia"), Buffer.from(big)))).toMatchObject({ error: "Foto demasiado pesada: 5 MB como máximo." });
  });
});

describe("the team's validation", () => {
  it("nothing the guest typed is declared, exported or closes the tax before validation; then it is, and the guest is locked out", async () => {
    const { bookingId, token } = await linkedStay(home, day(350), day(353), 1);
    expect(await guestAct.saveFicheAction(token, null, {}, form(adultValues("Nora"), PNG))).toMatchObject({ ok: true });
    // The tax follows the guest's fiche (provisional).
    expect(await getBookingTax(sigma, bookingId)).toMatchObject({ basis: "TRAVELERS", nights: 3 });
    await expect(setDeclared(admin.actor, bookingId, true)).rejects.toMatchObject({ code: "CHECKIN_TO_VALIDATE" });
    await expect(setTaxClosed(admin.actor, bookingId, true)).rejects.toMatchObject({ code: "CHECKIN_TO_VALIDATE" });
    const qs = `du=${day(350)}&au=${day(350)}&bien=${home}&format=csv`;
    let csv = await (await exportRoute(new Request(`http://localhost:3100/api/admin/declarations/export?${qs}`, { headers: admin.headers }))).text();
    expect(csv).not.toContain(LAST);

    // The team corrects the fiche at check-in: still to validate.
    const fiche = (await travelersForCapture(admin.actor, { bookingId })).travelers[0];
    expect(await saveTraveler(admin.actor, { bookingId }, fiche.id, { ...adultValues("Nora"), profession: "Architecte" })).toMatchObject({ ok: true });
    expect((await travelersForCapture(admin.actor, { bookingId })).travelers[0].pendingReview).toBe(true);

    as(admin.headers);
    expect(await teamAct.validateCheckinAction({ bookingId })).toEqual({ message: "Enregistrement en ligne validé (1 fiche vérifiée)." });
    expect(await teamAct.validateCheckinAction({ bookingId })).toEqual({ error: "Cet enregistrement en ligne est déjà validé." });
    const checkin = await stayCheckin(admin.actor, { bookingId });
    expect(checkin).toMatchObject({ status: "VALIDATED", pendingFiches: 0, validatedBy: admin.actor.user.name });
    // Locked for the guest: no field shown back, no write.
    const page = await guest.getGuestCheckin(token);
    expect(page).toMatchObject({ phase: "VALIDATED", status: "VALIDATED" });
    expect(page!.fiches[0].values).toBeNull();
    expect(await guest.saveGuestFiche(token, fiche.id, adultValues("Nora"), null, gctx())).toEqual({ ok: false, code: "locked" });
    expect(await guest.saveGuestFiche(token, null, adultValues("Olga"), null, gctx())).toEqual({ ok: false, code: "locked" });
    expect(await guest.submitGuestCheckin(token, { arrivalTime: "10:00", accept: "on", fullName: SIGNER }, gctx())).toEqual({ ok: false, code: "locked" });

    // Now declarable, exportable, the tax closable.
    expect(await setDeclared(admin.actor, bookingId, true)).toBe(1);
    csv = await (await exportRoute(new Request(`http://localhost:3100/api/admin/declarations/export?${qs}`, { headers: admin.headers }))).text();
    expect(csv).toContain(LAST);
    await setTaxClosed(admin.actor, bookingId, true);
    expect((await getBookingTax(sigma, bookingId))!.closedAt).not.toBeNull();
  });

  it("the agent of the welcome task validates at check-in, sees the arrival time on the task, never the signature's evidence", async () => {
    const { bookingId, token } = await linkedStay(home, md(1), md(3), 1);
    const task = await db.task.findFirstOrThrow({ where: { bookingId, type: "CHECKIN" } });
    await db.task.update({ where: { id: task.id }, data: { assigneeId: agent.id } });
    expect(await guestAct.saveFicheAction(token, null, {}, form(adultValues("Paz"), PNG))).toMatchObject({ ok: true });
    expect(await guestAct.submitCheckinAction(token, {}, form({ lang: "es", arrivalTime: "16:45", accept: "on", fullName: SIGNER }))).toMatchObject({ ok: true });

    const view = await getTask(agent.actor, task.id);
    expect(view!.booking).toMatchObject({ expectedArrival: "16:45", checkinStatus: "SUBMITTED" });
    const seen = await stayCheckin(agent.actor, { taskId: task.id });
    expect(seen).toMatchObject({ status: "SUBMITTED", arrivalTime: "16:45", signature: { evidence: null } });
    // Not through Déclarations, not without the task.
    await expect(stayCheckin(agent.actor, { bookingId })).rejects.toMatchObject({ status: 404 });
    as(agent.headers);
    expect(await teamAct.validateCheckinAction({ bookingId })).toMatchObject({ error: expect.any(String) });
    expect(await teamAct.validateCheckinAction({ taskId: task.id })).toEqual({ message: "Enregistrement en ligne validé (1 fiche vérifiée)." });
    expect(await db.traveler.findFirstOrThrow({ where: { bookingId }, select: { verifiedById: true } })).toEqual({ verifiedById: agent.id });
  });

  it("audits every step without personal data nor the token; the J-3 message carries the check-in link", async () => {
    const { bookingId, token } = await linkedStay(home, day(360), day(362), 1);
    await guestAct.saveFicheAction(token, null, {}, form(adultValues("Rita"), PNG));
    await guestAct.submitCheckinAction(token, {}, form({ lang: "es", arrivalTime: "20:15", accept: "on", fullName: SIGNER }));
    await stayCheckin(admin.actor, { bookingId });
    await validateCheckin(admin.actor, { bookingId });
    const rows = await db.auditLog.findMany({ where: { targetId: bookingId, action: { startsWith: "checkin." } }, orderBy: { createdAt: "asc" } });
    expect(rows.map((r) => r.action)).toEqual(["checkin.started", "checkin.traveler_added", "checkin.document_added", "checkin.submitted", "checkin.viewed", "checkin.validated"]);
    expect(rows.slice(0, 4).every((r) => r.actorId === null)).toBe(true);
    const all = JSON.stringify(rows);
    for (const clear of [LAST, `${DOC}R`, "1990-04-05", SIGNER, IP, token]) expect(all).not.toContain(clear);

    const values = await db.$transaction((tx) => stayValues(tx, bookingId));
    expect(values.values.lien_enregistrement).toBe(`http://localhost:3100/guide/${token}/enregistrement`);
  });

  it("the purge deletes the online check-in with the fiches once the retention delay is over", async () => {
    const purgeOrg = await makeOrg("checkin-purge");
    const purgeAdmin = await member("ADMIN", purgeOrg);
    const purgeHome = await makeHome(purgeOrg, "Riad purge");
    const { bookingId, token } = await linkedStay(purgeHome, day(370), day(372), 1, 0, purgeAdmin.actor);
    await guestAct.saveFicheAction(token, null, {}, form(adultValues("Sara"), PNG));
    await guestAct.submitCheckinAction(token, {}, form({ lang: "es", arrivalTime: "12:00", accept: "on", fullName: SIGNER }));
    await db.organization.update({ where: { id: purgeOrg }, data: { identityRetentionDays: 1 } });
    const report = await purgeIdentities({ organizationId: purgeOrg, today: new Date(`${day(374)}T00:00:00Z`) });
    expect(report.purgedTravelers).toBe(1);
    expect(await db.onlineCheckin.count({ where: { bookingId } })).toBe(0);
    expect(await db.traveler.count({ where: { bookingId } })).toBe(0);
  });
});
