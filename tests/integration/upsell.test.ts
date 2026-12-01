import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/generated/prisma/enums";

/**
 * « Ventes au bon moment » (Lot 9b) through the real server actions and functions: the settings (moments, services,
 * preparation time, homes opted out), the proposal block added to an automatic message (link to the guide with the
 * service preselected) and recorded as a proposal, the guide's proposals of the moment, early check-in / late check-out
 * offered and accepted only when the cleaning schedule allows it (a neighbouring stay's departure, its late check-out,
 * the preparation time), the request attached to its proposal (conversion), its confirmation moving the field tasks and
 * the guide's access times, and who may do what: anonymous visitors, guests, owners, agents and an associé without
 * double authentification are refused; another organization's associé finds nothing.
 *
 * Rows: two organizations of this file (templates, a partner, services, a home each), stays from day 400. The journal
 * is append-only: its entries stay in this file's organizations; the rest is removed at the end.
 */
const ctx = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => ctx.headers,
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), updateTag: vi.fn(), refresh: vi.fn() }));

const act = await import("@/app/admin/conciergerie/propositions/actions");
const conciergeAct = await import("@/app/admin/conciergerie/actions");
const reqAct = await import("@/app/admin/conciergerie/demandes/actions");
const { requestServiceAction } = await import("@/app/guide/[token]/actions");
const { createStaffEntry } = await import("@/lib/server/admin/bookings");
const { parseEntryForm } = await import("@/lib/admin/booking-form");
const { issueGuideLink } = await import("@/lib/server/guide/admin");
const { getGuestGuide, guideLookupLimiter } = await import("@/lib/server/guide/guest");
const { guestRequestClientLimiter, guestRequestStayLimiter } = await import("@/lib/server/concierge/guest");
const { getRequest } = await import("@/lib/server/concierge/requests");
const { upsellConversion, upsellSettingsView } = await import("@/lib/server/upsell/admin");
const { stayProposals } = await import("@/lib/upsell/proposals");
const { materializeAutoMessage } = await import("@/lib/messaging/auto");
const { DEFAULT_TEMPLATES } = await import("@/lib/messaging/defaults");
const { decryptBody } = await import("@/lib/secrets/messaging");
const { localInstant } = await import("@/lib/operations/schedule");
const { db } = await import("@/lib/server/db");
const { day } = await import("./helpers");
const { signedInMember } = await import("./staff");

type Authorized = import("@/lib/server/authz").Authorized;
interface Member {
  headers: Headers;
  actor: Authorized;
  id: string;
}

const TAG = `U${Date.now()}`;
const TZ = "Africa/Casablanca";
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const at = (n: number, minutes: number) => localInstant(utc(day(n)), minutes, TZ);
let orgA: string;
let orgB: string;
let admin: Member;
let otherAdmin: Member;
let homeA: string;
let homeB: string;
const svc: Record<"transfer" | "activity" | "early" | "late", string> = { transfer: "", activity: "", early: "", late: "" };
let otherService: string;
const refused = new Map<string, Headers>();

const as = (h: Headers) => {
  ctx.headers = h;
};
function form(values: Record<string, string | string[]>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
}

async function member(role: Role, organizationId: string | null, twoFactor = true): Promise<Member> {
  const m = await signedInMember({ role, organizationId, twoFactor, name: `${role} ${TAG}` });
  return { headers: m.headers, actor: { user: { id: m.user.id, name: m.user.name, email: m.user.email, role, twoFactorEnabled: twoFactor }, organizationId: organizationId ?? "" }, id: m.user.id };
}

async function setupOrg(name: string) {
  const id = (await db.organization.create({ data: { name: `${name} ${TAG}`, slug: `${name.toLowerCase()}-${TAG.toLowerCase()}` } })).id;
  await db.messageTemplate.createMany({ data: DEFAULT_TEMPLATES.map((t, position) => ({ organizationId: id, trigger: t.trigger, name: t.name, bodies: t.bodies, subjects: t.subjects, channel: t.channel ?? "AUTO", position })) });
  const owner = await db.user.create({ data: { name: `Owner ${TAG}`, email: `owner-${name.toLowerCase()}-${TAG.toLowerCase()}@test.sigma.test`, role: "OWNER", organizationId: id } });
  const place = await db.place.findFirstOrThrow({ where: { slug: "medina" } });
  const home = await db.listing.create({ data: { title: `Riad ventes ${name} ${TAG}`, description: "x", organizationId: id, placeId: place.id, ownerId: owner.id, address: `Derb ${TAG}`, lat: 31.63, lng: -7.99, maxGuests: 4, minNights: 1, priceCents: 90_000 } });
  return { id, home: home.id };
}

async function stay(actor: Authorized, listingId: string, from: number, to: number, phone: string) {
  const e = parseEntryForm("directe", { listingId, checkIn: day(from), checkOut: day(to), adults: "2", children: "0", note: "", guestName: "Lucía Fernández", guestPhone: phone, guestEmail: "", channel: "WHATSAPP", nightly: "", cleaning: "" });
  if (!e.ok) throw new Error(JSON.stringify(e.fieldErrors));
  return (await createStaffEntry(actor, e.entry)).id;
}

const service = (over: Record<string, string>) => ({ category: "OTHER", pricingModel: "PER_TRIP", salePrice: "200", partnerPrice: "80", leadTimeHours: "12", position: "0", active: "on", ...over });

async function createService(values: Record<string, string>) {
  await expect(conciergeAct.createServiceAction({}, form(values))).rejects.toThrow(/NEXT_REDIRECT/);
  return (await db.service.findFirstOrThrow({ where: { title: { path: ["fr"], equals: values.title_fr } } })).id;
}

/** A guest request through the real guide action (no account: the link's token). */
async function ask(token: string, values: Record<string, string>) {
  as(new Headers());
  return requestServiceAction(token, {}, form({ lang: "fr", date: day(400), time: "10:00", persons: "1", quantity: "1", phone: "+34 600 000 001", ...values }));
}

const settings = () => ({
  on_BOOKING_CONFIRMED: "on",
  svc_BOOKING_CONFIRMED: [svc.transfer],
  on_BEFORE_ARRIVAL_1D: "on",
  svc_BEFORE_ARRIVAL_1D: [svc.early],
  on_ARRIVAL_DAY: "on",
  svc_ARRIVAL_DAY: [svc.activity, svc.late],
  prepMinutes: "180",
});

let A: string;
let tokenA: string;

beforeAll(async () => {
  const a = await setupOrg("VentesA");
  const b = await setupOrg("VentesB");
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

  as(admin.headers);
  expect(await conciergeAct.createPartnerAction({}, form({ name: `Équipe ${TAG}`, type: "CLEANING", whatsapp: "+212600009911", preferredChannel: "WHATSAPP" }))).toEqual({ message: "Partenaire ajouté." });
  const partnerId = (await db.partner.findFirstOrThrow({ where: { organizationId: orgA } })).id;
  svc.transfer = await createService(service({ partnerId, category: "TRANSFER", title_fr: `Transfert ${TAG}`, salePrice: "250", partnerPrice: "180" }));
  svc.activity = await createService(service({ partnerId, category: "ACTIVITY", pricingModel: "PER_PERSON", title_fr: `Ourika ${TAG}`, salePrice: "450", partnerPrice: "350", leadTimeHours: "24" }));
  svc.early = await createService(service({ partnerId, title_fr: `Arrivée anticipée ${TAG}`, stayAdjustment: "EARLY_CHECKIN", stayAdjustMinutes: "60" }));
  svc.late = await createService(service({ partnerId, title_fr: `Départ tardif ${TAG}`, salePrice: "300", partnerPrice: "100", stayAdjustment: "LATE_CHECKOUT", stayAdjustMinutes: "60" }));
  as(otherAdmin.headers);
  expect(await conciergeAct.createPartnerAction({}, form({ name: `Autre ${TAG}`, type: "TRANSFER", whatsapp: "+212600009912", preferredChannel: "WHATSAPP" }))).toEqual({ message: "Partenaire ajouté." });
  otherService = await createService(service({ partnerId: (await db.partner.findFirstOrThrow({ where: { organizationId: orgB } })).id, category: "TRANSFER", title_fr: `Transfert B ${TAG}` }));
  as(admin.headers);

  A = await stay(admin.actor, homeA, 400, 403, "+34 600 000 001");
  tokenA = (await issueGuideLink(admin.actor, A)).token;
});

beforeEach(() => {
  as(admin.headers);
  guideLookupLimiter.reset();
  guestRequestClientLimiter.reset();
  guestRequestStayLimiter.reset();
});

afterAll(async () => {
  const orgs = [orgA, orgB];
  await db.serviceRequest.deleteMany({ where: { organizationId: { in: orgs } } });
  await db.$transaction([
    db.$queryRaw`SELECT set_config('sigma.ledger_reset', 'on', true)`,
    db.financialEntry.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.conversation.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.task.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.booking.deleteMany({ where: { organizationId: { in: orgs } } }),
  ]);
  await db.service.deleteMany({ where: { organizationId: { in: orgs } } });
  await db.partner.deleteMany({ where: { organizationId: { in: orgs } } });
  await db.listing.deleteMany({ where: { organizationId: { in: orgs } } });
});

describe("settings", () => {
  it("an associé saves the moments, their services and the preparation time; refused for a moment on without a service", async () => {
    expect((await act.saveUpsellSettingsAction({}, form({ on_MID_STAY: "on", prepMinutes: "180" }))).fieldErrors).toMatchObject({ svc_MID_STAY: expect.any(String) });
    expect(await act.saveUpsellSettingsAction({}, form(settings()))).toEqual({ message: "Réglages enregistrés." });
    const view = await upsellSettingsView(admin.actor);
    expect(view.moments.find((m) => m.trigger === "ARRIVAL_DAY")).toMatchObject({ enabled: true, serviceIds: [svc.activity, svc.late], message: "ON" });
    expect(view.services.find((s) => s.id === svc.early)).toMatchObject({ stayAdjustment: "EARLY_CHECKIN" });
    const audit = await db.auditLog.findFirstOrThrow({ where: { organizationId: orgA, action: "upsell.settings_updated" }, orderBy: { createdAt: "desc" } });
    expect(audit.details).toMatchObject({ prepMinutes: { from: 180, to: 180 } });
  });
});

describe("the proposal with the automatic message", () => {
  it("the confirmation carries the transfer, with a link to the guide that preselects it, recorded as a proposal sent", async () => {
    const row = await db.autoMessage.findFirstOrThrow({ where: { bookingId: A, trigger: "BOOKING_CONFIRMED" } });
    expect(row.status).toBe("SCHEDULED");
    const r = await db.$transaction((tx) => materializeAutoMessage(tx, row.id, { now: new Date(), canSend: () => false }));
    expect(r.kind).toBe("CREATED");
    const m = await db.message.findUniqueOrThrow({ where: { id: (r as { messageId: string }).messageId } });
    const text = decryptBody(m.bodyEnc, { organizationId: orgA, messageId: m.id }).text;
    expect(text).toContain("la conciergerie vous propose :");
    expect(text).toContain(`• Transfert ${TAG} — 250 MAD le trajet`);
    expect(text).toContain(`/guide/${tokenA}?lang=fr&service=${svc.transfer}&offre=reservation#services`);
    const offer = await db.upsellOffer.findUniqueOrThrow({ where: { bookingId_trigger: { bookingId: A, trigger: "BOOKING_CONFIRMED" } } });
    expect(offer).toMatchObject({ organizationId: orgA, serviceIds: [svc.transfer], messageId: m.id });
    expect(offer.sentAt).not.toBeNull();
    const audit = await db.auditLog.findFirstOrThrow({ where: { targetId: row.id, action: "auto_message.created" } });
    expect(audit.details).toMatchObject({ proposals: [svc.transfer] });
  });

  it("the eve of the arrival proposes the early check-in at the time the schedule allows (linen from 11:00 + 3 h → 14:00)", async () => {
    const row = await db.autoMessage.findFirstOrThrow({ where: { bookingId: A, trigger: "BEFORE_ARRIVAL_1D" } });
    const now = new Date(row.scheduledAt.getTime() + 60_000);
    const r = await db.$transaction((tx) => materializeAutoMessage(tx, row.id, { now, canSend: () => false }));
    const m = await db.message.findUniqueOrThrow({ where: { id: (r as { messageId: string }).messageId } });
    const text = decryptBody(m.bodyEnc, { organizationId: orgA, messageId: m.id }).text;
    expect(text).toContain(`• Arrivée anticipée ${TAG} — Arrivée dès 14:00 · 200 MAD le trajet`);
    expect(text).toContain(`service=${svc.early}&offre=j-1#services`);
    // The guide at that moment: the eve's proposal first, then the booking's.
    const g = (await getGuestGuide(tokenA, { now }))!;
    expect(g.proposals.map((p) => [p.trigger, p.services.map((s) => s.id)])).toEqual([
      ["BEFORE_ARRIVAL_1D", [svc.early]],
      ["BOOKING_CONFIRMED", [svc.transfer]],
    ]);
    expect(g.services.services.find((s) => s.id === svc.early)).toMatchObject({ adjustment: { kind: "EARLY_CHECKIN", day: day(400), time: "14:00" } });
    // During the stay: the arrival's proposals (activity, late check-out: nobody arrives after).
    const during = (await getGuestGuide(tokenA, { now: at(401, 12 * 60) }))!;
    expect(during.proposals.map((p) => [p.trigger, p.services.map((s) => s.id)])).toEqual([["ARRIVAL_DAY", [svc.activity, svc.late]]]);
    expect(JSON.stringify(during)).not.toMatch(/partnerPrice|marginCents|":(80|8000)[,}]/);
  });
});

describe("early check-in and late check-out follow the cleaning schedule", () => {
  let P: string;
  let tokenP: string;
  let lateP: string;

  it("a guest leaving the same day keeps it possible (11:00 + 3 h); their late check-out takes the gap", async () => {
    P = await stay(admin.actor, homeA, 397, 400, "+33 600 000 002");
    tokenP = (await issueGuideLink(admin.actor, P)).token;
    const now = new Date();
    expect((await stayProposals(db, A, "BEFORE_ARRIVAL_1D", { now, locale: "fr" })).services.map((s) => s.id)).toEqual([svc.early]);
    // P leaves at 12:00 instead of 11:00: 12:00 + 3 h = 15:00 ≤ A's arrival at 15:00, so it is possible…
    expect(await ask(tokenP, { serviceId: svc.late, offre: "arrivee", via: "guide" })).toMatchObject({ ok: true });
    lateP = (await db.serviceRequest.findFirstOrThrow({ where: { bookingId: P, serviceId: svc.late } })).id;
    expect(await db.serviceRequest.findUniqueOrThrow({ where: { id: lateP } })).toMatchObject({ stayAdjustment: "LATE_CHECKOUT", serviceDate: utc(day(400)), startMinutes: 12 * 60, quantity: 1, persons: 1, upsellVia: "GUIDE" });
    // …and then A can't arrive at 14:00 any more: not proposed, not listed in the guide, refused if asked.
    expect((await stayProposals(db, A, "BEFORE_ARRIVAL_1D", { now, locale: "fr" })).services).toEqual([]);
    expect((await getGuestGuide(tokenA))!.services.services.some((s) => s.id === svc.early)).toBe(false);
    expect(await ask(tokenA, { serviceId: svc.early, offre: "j-1", via: "message" })).toMatchObject({ error: expect.stringContaining("planning du logement ne le permet pas") });
    // Asked twice: refused.
    expect(await ask(tokenP, { serviceId: svc.late })).toMatchObject({ error: expect.stringContaining("déjà demandé") });
  });

  it("once P's late check-out is cancelled, A's early check-in is possible again and counts for the eve's proposal", async () => {
    expect(await reqAct.setRequestStatusAction(lateP, "CANCELLED")).toMatchObject({ message: expect.any(String) });
    expect(await ask(tokenA, { serviceId: svc.early, date: day(410), time: "08:00", offre: "j-1", via: "message" })).toMatchObject({ ok: true });
    const r = await db.serviceRequest.findFirstOrThrow({ where: { bookingId: A, serviceId: svc.early } });
    const offer = await db.upsellOffer.findUniqueOrThrow({ where: { bookingId_trigger: { bookingId: A, trigger: "BEFORE_ARRIVAL_1D" } } });
    // The day and time are the service's, whatever the form said.
    expect(r).toMatchObject({ stayAdjustment: "EARLY_CHECKIN", serviceDate: utc(day(400)), startMinutes: 14 * 60, upsellOfferId: offer.id, upsellVia: "MESSAGE", saleTotalCents: 20_000, marginCents: 12_000 });
    expect(await ask(tokenA, { serviceId: svc.early })).toMatchObject({ error: expect.stringContaining("déjà demandé") });
    // Now P can't leave later: A arrives at 14:00.
    expect(await ask(tokenP, { serviceId: svc.late })).toMatchObject({ error: expect.stringContaining("ne le permet pas") });
    // The transfer from the guide's proposal of the booking's moment.
    expect(await ask(tokenA, { serviceId: svc.transfer, date: day(400), time: "12:00", offre: "reservation", via: "guide" })).toMatchObject({ ok: true });
    const confirmationOffer = await db.upsellOffer.findUniqueOrThrow({ where: { bookingId_trigger: { bookingId: A, trigger: "BOOKING_CONFIRMED" } } });
    expect(await db.serviceRequest.findFirstOrThrow({ where: { bookingId: A, serviceId: svc.transfer } })).toMatchObject({ upsellVia: "GUIDE", upsellOfferId: confirmationOffer.id, stayAdjustment: null });
    // A proposal belongs to its stay (database rule).
    const pOffer = await db.upsellOffer.findUniqueOrThrow({ where: { bookingId_trigger: { bookingId: P, trigger: "ARRIVAL_DAY" } } });
    await expect(db.serviceRequest.update({ where: { id: r.id }, data: { upsellOfferId: pOffer.id } })).rejects.toThrow(/upsell_booking_check/);
  });

  it("confirmed: the welcome and the day's preparation move to 14:00, the guide opens the codes at 14:00", async () => {
    const r = await db.serviceRequest.findFirstOrThrow({ where: { bookingId: A, serviceId: svc.early } });
    const detail = (await getRequest(admin.actor, r.id))!;
    expect(detail).toMatchObject({ upsell: { via: "MESSAGE", moment: "La veille de l'arrivée (J-1)" }, adjustment: { kind: "EARLY_CHECKIN", label: "Arrivée anticipée à 14:00", stillFits: true } });
    expect(await reqAct.markSentAction(r.id, "WHATSAPP")).toMatchObject({ message: expect.any(String) });
    expect(await reqAct.setRequestStatusAction(r.id, "CONFIRMED")).toMatchObject({ message: expect.any(String) });
    const fourteen = at(400, 14 * 60).toISOString();
    const tasks = await db.task.findMany({ where: { listingId: homeA, scheduledDate: utc(day(400)) }, select: { id: true, type: true, bookingId: true, startsAt: true, endsAt: true } });
    expect(tasks.find((t) => t.type === "CHECKIN" && t.bookingId === A)!.startsAt.toISOString()).toBe(fourteen);
    expect(tasks.find((t) => t.type === "LINEN" && t.bookingId === A)!.endsAt.toISOString()).toBe(fourteen);
    expect(tasks.find((t) => t.type === "CLEANING" && t.bookingId === P)!.endsAt.toISOString()).toBe(fourteen);
    const moved = await db.auditLog.findMany({ where: { organizationId: orgA, action: "task.rescheduled", targetId: { in: tasks.map((t) => t.id) } } });
    expect(moved.length).toBeGreaterThanOrEqual(3);
    expect(moved[0].details).toMatchObject({ reason: "stay_adjustment", requestId: r.id });
    const g = (await getGuestGuide(tokenA, { now: at(399, 12 * 60) }))!;
    expect(g.access.opensTime).toBe("14:00");
    expect(g.stay.arrivalTime).toBe("14:00");
  });
});

describe("conversion", () => {
  it("proposals sent → requests made, revenue and margin of the confirmed ones; nothing of another organization", async () => {
    const s = await upsellConversion(orgA, null);
    expect(s.total).toMatchObject({ sent: 2, converted: 2, conversionBps: 10_000, requests: 2, confirmed: 1, saleCents: 20_000, marginCents: 12_000 });
    expect(s.byMoment.find((m) => m.trigger === "BEFORE_ARRIVAL_1D")).toMatchObject({ sent: 1, converted: 1, confirmed: 1 });
    // P's proposal was only shown in the guide; its request was cancelled.
    expect(s.guideOnly).toMatchObject({ requests: 1, confirmed: 0 });
    expect((await upsellConversion(orgB, 30)).total).toMatchObject({ sent: 0, requests: 0, conversionBps: null });
  });
});

describe("a home opted out", () => {
  it("gets no proposal, neither in the messages nor in the guide", async () => {
    expect(await act.saveUpsellHomesAction({}, form({}))).toEqual({ message: "1 bien(s) mis à jour." });
    expect(await db.listing.findUniqueOrThrow({ where: { id: homeA }, select: { upsellEnabled: true } })).toEqual({ upsellEnabled: false });
    expect((await stayProposals(db, A, "ARRIVAL_DAY", { now: at(401, 12 * 60), locale: "fr" })).services).toEqual([]);
    expect((await getGuestGuide(tokenA, { now: at(401, 12 * 60) }))!.proposals).toEqual([]);
    expect(await act.saveUpsellHomesAction({}, form({ home: homeA }))).toEqual({ message: "1 bien(s) mis à jour." });
  });
});

describe("who may do what", () => {
  it("refuses anonymous visitors, guests, owners, agents and an associé without double authentification", async () => {
    for (const [who, headers] of refused) {
      as(headers);
      for (const r of [await act.saveUpsellSettingsAction({}, form({ ...settings(), on_MID_STAY: "on", svc_MID_STAY: svc.activity })), await act.saveUpsellHomesAction({}, form({}))]) {
        expect(r.error, who).toMatch(/Connectez-vous|Accès refusé|double authentification/);
      }
    }
    expect((await db.upsellSetting.findUniqueOrThrow({ where: { organizationId_trigger: { organizationId: orgA, trigger: "MID_STAY" } } })).enabled).toBe(false);
    expect(await db.listing.findUniqueOrThrow({ where: { id: homeA }, select: { upsellEnabled: true } })).toEqual({ upsellEnabled: true });
  });

  it("another organization's associé can't use Sigma's services or homes, and sees none of them; a guest can't ask for another organization's service", async () => {
    as(otherAdmin.headers);
    expect(await act.saveUpsellSettingsAction({}, form({ on_ARRIVAL_DAY: "on", svc_ARRIVAL_DAY: [svc.activity], prepMinutes: "180" }))).toEqual({ error: "Un des services choisis n'existe pas (ou plus) dans votre catalogue." });
    expect(await act.saveUpsellHomesAction({}, form({ home: homeA }))).toEqual({ error: "Bien introuvable." });
    const view = await upsellSettingsView(otherAdmin.actor);
    expect(view.services.map((s) => s.id)).toEqual([otherService]);
    expect(view.homes.map((h) => h.id)).toEqual([homeB]);
    expect(await act.saveUpsellSettingsAction({}, form({ on_ARRIVAL_DAY: "on", svc_ARRIVAL_DAY: [otherService], prepMinutes: "120" }))).toEqual({ message: "Réglages enregistrés." });
    expect(await db.organization.findUniqueOrThrow({ where: { id: orgA }, select: { upsellPrepMinutes: true } })).toEqual({ upsellPrepMinutes: 180 });
    expect(await ask(tokenA, { serviceId: otherService, offre: "arrivee", via: "guide" })).toMatchObject({ fieldErrors: { service: expect.any(String) } });
    expect(await db.serviceRequest.count({ where: { serviceId: otherService } })).toBe(0);
  });
});
