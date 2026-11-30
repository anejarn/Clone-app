import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";
import type { Role, ServiceRequestStatus } from "@/lib/generated/prisma/enums";

/**
 * V2-2, portail partenaires, through the real server actions, routes and functions: an associé invites an access from
 * the partner's page (the existing invitation flow, role PARTNER), the invitee creates the account, signs in and lands
 * on /partenaire; the request assigned in the partner's space (markSent PORTAL, the partner's accesses told by e-mail);
 * accept, refuse with a reason, confirm done — reflected in the admin request and audited with the partner's account as
 * actor; the monthly statement (totals, PDF); the payment marked by month.
 *
 * Isolation: a partner never reads another partner's requests (same organization), another organization's, the sale
 * price, the margin or the guest's contact (unless shared), even with the right ids (null / « introuvable »); a partner
 * account gets no admin page, action or API, nor the owner portal; a partner account of organization A gets nothing
 * of organization B, also with row-level security alone (DATABASE_RLS=on, web server's « none » default).
 *
 * Rows are on homes, partners and services this file creates (TAG), in Sigma and in an organization of its own,
 * removed at the end (journal entries of the requests done stay: the journal is append-only).
 */
const ctx = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => ctx.headers,
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), updateTag: vi.fn(), refresh: vi.fn() }));

const portalAct = await import("@/app/admin/conciergerie/partner-portal-actions");
const reqAct = await import("@/app/admin/conciergerie/demandes/actions");
const conciergeAct = await import("@/app/admin/conciergerie/actions");
const partnerAct = await import("@/app/partenaire/actions");
const userActs = await import("@/app/admin/utilisateurs/actions");
const { GET: pdfRoute } = await import("@/app/partenaire/releves/[mois]/pdf/route");
const { GET: langRoute } = await import("@/app/partenaire/langue/route");
const { GET: dashboardApi } = await import("@/app/api/admin/dashboard/route");
const { GET: ownerStatementRoute } = await import("@/app/api/finances/statements/[id]/route");
const { acceptWithNewAccount, viewInvitation } = await import("@/lib/server/invitations");
const { changeUserRole } = await import("@/lib/server/admin/users");
const portal = await import("@/lib/server/partner/portal");
const { partnerPortalAdmin } = await import("@/lib/server/partner/admin");
const { getRequest } = await import("@/lib/server/concierge/requests");
const { checkAccess, requirePartnerAction, requireOwnerPage } = await import("@/lib/server/authz");
const { ADMIN_SECTIONS } = await import("@/lib/admin/sections");
const { localInstant } = await import("@/lib/operations/schedule");
const { setNotifier } = await import("@/lib/notifications");
const { db } = await import("@/lib/server/db");
const { setDefaultScope } = await import("@/lib/server/db-scope");
const { day, sigmaOrgId } = await import("./helpers");
const { signIn, signedInMember, STAFF_PASSWORD } = await import("./staff");
const { pdfText } = await import("../support/pdf-text");

type Authorized = import("@/lib/server/authz").Authorized;
type Notification = import("@/lib/notifications").Notification;

const sigma = await sigmaOrgId();
const TAG = `PP${Date.now()}`;
const TZ = "Africa/Casablanca";
const GUEST_PHONE = "+34 600 777 001";
const GUEST_EMAIL = `lucia-${TAG.toLowerCase()}@guest.example`;
const PARTNER_EMAIL = `hammam-${TAG.toLowerCase()}@test.sigma.test`;
const FIXTURES = { kind: "system", reason: "integration test fixtures" } as const;
const PAST = "2025-06";

interface Member {
  headers: Headers;
  actor: Authorized;
  id: string;
}

let admin: Member;
let otherAdmin: Member;
let otherOrg: string;
let partnerA: string;
let partnerB: string;
let partnerC: string;
let serviceA: string;
let serviceB: string;
let serviceC: string;
let bookingSigma: string;
let bookingOther: string;
let partnerUser: { id: string; headers: Headers };
let partnerBUser: { id: string; headers: Headers };
let partnerCUser: { id: string; headers: Headers };
const homes: string[] = [];
const createdUsers: string[] = [];
const sent: Notification[] = [];

const as = (h: Headers) => {
  ctx.headers = h;
};
function form(values: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.append(k, v);
  return f;
}
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);

async function member(role: Role, organizationId: string | null, twoFactor = true): Promise<Member> {
  const m = await signedInMember({ role, organizationId, twoFactor, name: `${role} ${TAG}` });
  createdUsers.push(m.user.id);
  return { headers: m.headers, actor: { user: { id: m.user.id, name: m.user.name, email: m.user.email, role, twoFactorEnabled: twoFactor }, organizationId: organizationId ?? "" }, id: m.user.id };
}

/** A PARTNER account made directly (fixtures), signed in. */
async function partnerAccount(organizationId: string, partnerId: string) {
  const m = await signedInMember({ role: "PARTNER", organizationId, twoFactor: false, name: `Partenaire ${TAG}`, partnerId });
  createdUsers.push(m.user.id);
  return { id: m.user.id, headers: m.headers };
}

async function home(organizationId: string) {
  const owner = await db.user.create({ data: { name: `Owner ${TAG}`, email: `owner-${organizationId}-${TAG.toLowerCase()}@test.sigma.test`, role: "OWNER", organizationId } });
  createdUsers.push(owner.id);
  const place = await db.place.findFirstOrThrow({ where: { slug: "medina" } });
  const l = await db.listing.create({
    data: { title: `Riad partenaires ${TAG}`, description: "x", organizationId, placeId: place.id, ownerId: owner.id, address: `12 Derb ${TAG}`, lat: 31.63, lng: -7.99, maxGuests: 4, minNights: 1, priceCents: 90_000 },
  });
  homes.push(l.id);
  const b = await db.booking.create({
    data: { organizationId, listingId: l.id, checkIn: utc(day(300)), checkOut: utc(day(305)), adults: 2, guestName: "Lucía Fernández", guestPhone: GUEST_PHONE, guestEmail: GUEST_EMAIL, channel: "WHATSAPP", nightlyCents: 90_000, cleaningFeeCents: 0, serviceFeeCents: 0, totalCents: 450_000 },
  });
  return { listingId: l.id, bookingId: b.id };
}

async function partner(organizationId: string, name: string) {
  return (await db.partner.create({ data: { organizationId, name: `${name} ${TAG}`, type: "HAMMAM", whatsapp: "+212600009999", email: `contact-${name.toLowerCase().replace(/\W/g, "")}-${TAG.toLowerCase()}@partner.example`, preferredChannel: "WHATSAPP" } })).id;
}

async function service(organizationId: string, partnerId: string) {
  return (
    await db.service.create({
      data: { organizationId, partnerId, category: "HAMMAM", title: { fr: `Hammam ${TAG}` }, pricingModel: "PER_PERSON", salePriceCents: 45_000, partnerPriceCents: 33_000, options: [{ id: "massage", label: { fr: "Massage", en: "Massage", es: "Masaje" }, saleCents: 35_000, partnerCents: 25_000, perUnit: true }] },
    })
  ).id;
}

/** A request in `status` (fixtures), assigned (sent) unless NEW; totals 2 × 450 / 2 × 330 MAD. */
async function request(o: { organizationId: string; bookingId: string; serviceId: string; partnerId: string; status: ServiceRequestStatus; day?: string; priced?: boolean; paid?: boolean }) {
  const now = new Date();
  const priced = o.priced ?? true;
  const iso = o.day ?? day(302);
  const sentAt = o.status === "NEW" ? null : new Date(now.getTime() - 60_000);
  return (
    await db.serviceRequest.create({
      data: {
        organizationId: o.organizationId,
        bookingId: o.bookingId,
        serviceId: o.serviceId,
        partnerId: o.partnerId,
        status: o.status,
        serviceDate: utc(iso),
        startMinutes: 600,
        scheduledAt: localInstant(utc(iso), 600, TZ),
        quantity: 2,
        persons: 2,
        titleSnapshot: `Hammam ${TAG}`,
        category: "HAMMAM",
        pricingModel: priced ? "PER_PERSON" : "ON_QUOTE",
        options: [{ id: "massage", label: { fr: "Massage", en: "Massage", es: "Masaje" }, saleCents: 35_000, partnerCents: 25_000, perUnit: true }],
        unitSaleCents: priced ? 45_000 : null,
        unitPartnerCents: priced ? 33_000 : null,
        saleTotalCents: priced ? 90_000 : null,
        partnerTotalCents: priced ? 66_000 : null,
        marginCents: priced ? 24_000 : null,
        guestNote: "Allergie aux huiles parfumées",
        contactPhone: GUEST_PHONE,
        guestLocale: "fr",
        ...(sentAt && { sentAt, sentVia: "WHATSAPP" as const }),
        ...((o.status === "CONFIRMED" || o.status === "DONE") && { confirmedAt: now }),
        ...(o.status === "DONE" && { doneAt: now }),
        ...(o.status === "REFUSED" && { refusedAt: now }),
        ...(o.status === "CANCELLED" && { cancelledAt: now }),
        ...(o.paid && { partnerPaidAt: now, partnerPaidById: admin.id }),
      },
    })
  ).id;
}

/** Runs fn as the web server would: inside a request, nothing scoped unless the code binds it (row-level security). */
async function asWebRequest<T>(fn: () => Promise<T>): Promise<T> {
  setDefaultScope({ kind: "none" });
  try {
    return await workAsyncStorage.run({ route: "/test" } as unknown as WorkStore, fn);
  } finally {
    setDefaultScope(FIXTURES);
  }
}

beforeAll(async () => {
  setNotifier({ name: "test", channels: ["email"], send: async (n) => (sent.push(n), { delivered: true, channel: "email" }) });
  admin = await member("ADMIN", sigma);
  otherOrg = (await db.organization.create({ data: { name: "Autre conciergerie partenaires", slug: `pp-${TAG.toLowerCase()}` } })).id;
  otherAdmin = await member("ADMIN", otherOrg);
  partnerA = await partner(sigma, "Hammam A");
  partnerB = await partner(sigma, "Hammam B");
  partnerC = await partner(otherOrg, "Hammam C");
  serviceA = await service(sigma, partnerA);
  serviceB = await service(sigma, partnerB);
  serviceC = await service(otherOrg, partnerC);
  bookingSigma = (await home(sigma)).bookingId;
  bookingOther = (await home(otherOrg)).bookingId;
  partnerBUser = await partnerAccount(sigma, partnerB);
  partnerCUser = await partnerAccount(otherOrg, partnerC);
});

beforeEach(() => {
  as(admin.headers);
  sent.length = 0;
});

afterAll(async () => {
  const requestIds = (await db.serviceRequest.findMany({ where: { partnerId: { in: [partnerA, partnerB, partnerC] } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ targetId: { in: [...requestIds, partnerA, partnerB, partnerC, ...createdUsers, ...homes] } }, { organizationId: otherOrg }, { details: { path: ["partnerId"], equals: partnerA } }] } });
  await db.serviceRequest.deleteMany({ where: { id: { in: requestIds } } });
  await db.service.deleteMany({ where: { id: { in: [serviceA, serviceB, serviceC] } } });
  await db.invitation.deleteMany({ where: { partnerId: { in: [partnerA, partnerB, partnerC] } } });
  // Partner accounts hold their partner: they go first (the rest of the accounts with tests/integration/cleanup-accounts.ts).
  const partnerAccounts = (await db.user.findMany({ where: { partnerId: { in: [partnerA, partnerB, partnerC] } }, select: { id: true } })).map((u) => u.id);
  await db.user.deleteMany({ where: { id: { in: partnerAccounts } } });
  await db.partner.deleteMany({ where: { id: { in: [partnerA, partnerB, partnerC] } } });
  await db.booking.deleteMany({ where: { listingId: { in: homes } } });
  await db.listing.deleteMany({ where: { id: { in: homes } } });
  await db.user.deleteMany({ where: { OR: [{ organizationId: otherOrg }, { id: { in: createdUsers } }] } });
  await db.organization.delete({ where: { id: otherOrg } });
  setNotifier(undefined);
});

describe("invitation from the partner's page", () => {
  it("an associé invites an access for the partner; the invitee creates the account (role PARTNER, linked) and lands on /partenaire", async () => {
    const r = await portalAct.invitePartnerAction(partnerA, {}, form({ email: PARTNER_EMAIL, phone: "" }));
    expect(r.error).toBeUndefined();
    expect(r.issued?.link).toMatch(/\/invitation\/[A-Za-z0-9_-]+$/);
    const token = r.issued!.link.split("/").pop()!;
    const inv = await db.invitation.findFirstOrThrow({ where: { email: PARTNER_EMAIL, organizationId: sigma } });
    expect(inv).toMatchObject({ role: "PARTNER", partnerId: partnerA });
    expect(await viewInvitation(token)).toMatchObject({ role: "PARTNER", partnerName: `Hammam A ${TAG}`, status: "PENDING" });
    // The invitation's audit names the partner (shown on its page).
    expect(await db.auditLog.count({ where: { action: "invitation.created", targetId: inv.id, details: { path: ["partnerId"], equals: partnerA } } })).toBe(1);

    const accepted = await acceptWithNewAccount(token, { name: "Leïla Test", password: STAFF_PASSWORD });
    expect(accepted.role).toBe("PARTNER");
    const u = await db.user.findUniqueOrThrow({ where: { id: accepted.userId } });
    expect(u).toMatchObject({ role: "PARTNER", partnerId: partnerA, organizationId: sigma, twoFactorEnabled: false });
    createdUsers.push(u.id);
    partnerUser = { id: u.id, headers: await signIn(u.email) };
    const access = await checkAccess(["PARTNER"], { headers: partnerUser.headers });
    expect(access).toMatchObject({ ok: true, organizationId: sigma, user: { role: "PARTNER", partnerId: partnerA } });
    expect((await partnerPortalAdmin(admin.actor, partnerA)).accounts.map((a) => a.id)).toEqual([u.id]);
  });

  it("refuses an inactive partner, another organization's partner, non-associés; the role is never given in Utilisateurs", async () => {
    await db.partner.update({ where: { id: partnerB }, data: { active: false } });
    try {
      expect((await portalAct.invitePartnerAction(partnerB, {}, form({ email: `x-${TAG.toLowerCase()}@test.sigma.test`, phone: "" }))).error).toMatch(/désactivé/);
    } finally {
      await db.partner.update({ where: { id: partnerB }, data: { active: true } });
    }
    expect((await portalAct.invitePartnerAction(partnerC, {}, form({ email: `y-${TAG.toLowerCase()}@test.sigma.test`, phone: "" }))).error).toBe("Partenaire introuvable.");
    expect(await db.invitation.count({ where: { partnerId: partnerC } })).toBe(0);
    for (const h of [partnerUser.headers, (await member("AGENT", sigma)).headers, (await member("OWNER", sigma, false)).headers, new Headers()]) {
      as(h);
      expect((await portalAct.invitePartnerAction(partnerA, {}, form({ email: `z-${TAG.toLowerCase()}@test.sigma.test`, phone: "" }))).error).toMatch(/Connectez-vous|Accès refusé|double authentification/);
      expect((await portalAct.markPartnerMonthPaidAction(partnerA, PAST)).error).toMatch(/Connectez-vous|Accès refusé|double authentification/);
    }
    as(admin.headers);
    // Utilisateurs never gives the role (it would name no partner): the form refuses it, the server too.
    expect(await userActs.changeRoleAction(partnerBUser.id, {}, form({ role: "PARTNER" }))).toEqual({ error: "Rôle inconnu." });
    await expect(changeUserRole(admin.actor, partnerBUser.id, "PARTNER")).rejects.toThrow(/invitation depuis la fiche du partenaire/);
    await expect(db.user.update({ where: { id: partnerUser.id }, data: { partnerId: null } })).rejects.toThrow(/users_partner_check/);
    await expect(db.user.update({ where: { id: admin.id }, data: { partnerId: partnerA } })).rejects.toThrow(/users_partner_check/);
    // A partner account can't be linked to another organization's partner (composite foreign key).
    await expect(db.user.update({ where: { id: partnerUser.id }, data: { partnerId: partnerC } })).rejects.toThrow();
  });
});

describe("the partner's space", () => {
  it("shows only the partner's assigned requests, with what to deliver and never the sale price, margin or guest contact", async () => {
    const assigned = await request({ organizationId: sigma, bookingId: bookingSigma, serviceId: serviceA, partnerId: partnerA, status: "SENT_TO_PARTNER" });
    const fresh = await request({ organizationId: sigma, bookingId: bookingSigma, serviceId: serviceA, partnerId: partnerA, status: "NEW" });
    const othersB = await request({ organizationId: sigma, bookingId: bookingSigma, serviceId: serviceB, partnerId: partnerB, status: "SENT_TO_PARTNER" });
    const othersC = await request({ organizationId: otherOrg, bookingId: bookingOther, serviceId: serviceC, partnerId: partnerC, status: "SENT_TO_PARTNER" });
    const { viewer } = await (as(partnerUser.headers), requirePartnerAction());
    const lists = await portal.partnerRequests(viewer, "en");
    const ids = [...lists.toAnswer, ...lists.upcoming, ...lists.past].map((r) => r.id);
    expect(ids).toContain(assigned);
    for (const x of [fresh, othersB, othersC]) expect(ids).not.toContain(x);
    for (const x of [fresh, othersB, othersC]) expect(await portal.partnerRequest(viewer, x)).toBeNull();
    // Forged viewers get nothing either: the organization and the partner must both match.
    expect(await portal.partnerRequest({ ...viewer, partnerId: partnerC }, othersC)).toBeNull();
    expect(await portal.partnerRequest({ ...viewer, organizationId: otherOrg }, assigned)).toBeNull();

    const r = (await portal.partnerRequest(viewer, assigned, "en"))!;
    expect(r).toMatchObject({ status: "SENT_TO_PARTNER", persons: 2, guestFirstName: "Lucía", guestPhone: null, guestNote: "Allergie aux huiles parfumées", options: ["Massage"], partnerTotalCents: 66_000, can: { accept: true, refuse: true, complete: false } });
    expect(r.meetingPoint.address).toBe(`12 Derb ${TAG}`);
    const payload = JSON.stringify(lists) + JSON.stringify(r);
    for (const secret of ["90000", "24000", "45000", "saleTotal", "margin", "Fernández", GUEST_PHONE, GUEST_EMAIL, "contact-hammam"]) expect(payload).not.toContain(secret);

    // Shared by an associé for this request only: the phone appears.
    as(admin.headers);
    expect(await reqAct.setGuestPhoneSharedAction(assigned, {}, form({ shared: "on" }))).toEqual({ message: "Enregistré." });
    expect((await portal.partnerRequest(viewer, assigned))!.guestPhone).toBe(GUEST_PHONE);
    expect(await reqAct.setGuestPhoneSharedAction(assigned, {}, form({}))).toEqual({ message: "Enregistré." });
    expect((await portal.partnerRequest(viewer, assigned))!.guestPhone).toBeNull();
    expect(await db.auditLog.count({ where: { targetId: assigned, action: "service_request.guest_phone_shared" } })).toBe(2);
  });

  it("accept → confirmed, refuse with a reason, confirm done → posted; each reflected in the admin request and audited", async () => {
    const a = await request({ organizationId: sigma, bookingId: bookingSigma, serviceId: serviceA, partnerId: partnerA, status: "SENT_TO_PARTNER" });
    const b = await request({ organizationId: sigma, bookingId: bookingSigma, serviceId: serviceA, partnerId: partnerA, status: "SENT_TO_PARTNER" });
    const quote = await request({ organizationId: sigma, bookingId: bookingSigma, serviceId: serviceA, partnerId: partnerA, status: "SENT_TO_PARTNER", priced: false });
    as(partnerUser.headers);
    expect(await partnerAct.completeRequestAction(a)).toEqual({ error: expect.stringMatching(/changé/) });
    expect(await partnerAct.acceptRequestAction(quote)).toEqual({ error: expect.stringMatching(/prix/) });
    expect(await partnerAct.acceptRequestAction(a)).toEqual({ message: "Demande acceptée." });
    expect(await partnerAct.acceptRequestAction(a)).toEqual({ error: expect.stringMatching(/changé/) });
    expect(await partnerAct.refuseRequestAction(b, {}, form({ reason: "  " }))).toEqual({ error: expect.stringMatching(/raison/) });
    expect(await partnerAct.refuseRequestAction(b, {}, form({ reason: "Complet ce jour-là" }))).toEqual({ message: "Demande refusée." });
    expect(await partnerAct.completeRequestAction(a)).toEqual({ message: "Prestation confirmée comme réalisée." });

    expect(await db.serviceRequest.findUniqueOrThrow({ where: { id: a } })).toMatchObject({ status: "DONE", confirmedAt: expect.any(Date), doneAt: expect.any(Date) });
    expect(await db.serviceRequest.findUniqueOrThrow({ where: { id: b } })).toMatchObject({ status: "REFUSED", refusalReason: "Complet ce jour-là" });
    // The journal got the margin and the partner's cost, as when an associé marks it done.
    const entries = await db.financialEntry.findMany({ where: { serviceRequestId: a }, select: { account: true, amountCents: true, actorId: true } });
    expect(entries.map((e) => [e.account, e.amountCents]).sort()).toEqual([["SERVICE_MARGIN", 24_000], ["SERVICE_PARTNER_COST", 66_000]]);
    expect(entries.every((e) => e.actorId === partnerUser.id)).toBe(true);

    const audits = await db.auditLog.findMany({ where: { targetId: { in: [a, b] } }, select: { action: true, actorId: true, details: true } });
    expect(audits.map((x) => x.action).sort()).toEqual(["service_request.partner_accepted", "service_request.partner_done", "service_request.partner_refused"]);
    expect(audits.every((x) => x.actorId === partnerUser.id && (x.details as { partnerId?: string }).partnerId === partnerA)).toBe(true);
    expect(JSON.stringify(audits)).not.toContain("Complet");

    // The associés see it: status, the refusal reason, the partner's activity with timestamps.
    as(admin.headers);
    expect(await getRequest(admin.actor, a)).toMatchObject({ status: "DONE", doneAt: expect.any(String), portal: { canMarkPaid: true, partnerPaidAt: null } });
    expect(await getRequest(admin.actor, b)).toMatchObject({ status: "REFUSED", refusedAt: expect.any(String), portal: { refusalReason: "Complet ce jour-là" } });
  });

  it("another partner (same organization) and another organization's partner can't act on these requests", async () => {
    const a = await request({ organizationId: sigma, bookingId: bookingSigma, serviceId: serviceA, partnerId: partnerA, status: "SENT_TO_PARTNER" });
    const c = await request({ organizationId: otherOrg, bookingId: bookingOther, serviceId: serviceC, partnerId: partnerC, status: "SENT_TO_PARTNER" });
    for (const h of [partnerBUser.headers, partnerCUser.headers]) {
      as(h);
      expect(await partnerAct.acceptRequestAction(a)).toEqual({ error: "Demande introuvable." });
      expect(await partnerAct.refuseRequestAction(a, {}, form({ reason: "Non" }))).toEqual({ error: "Demande introuvable." });
      expect(await partnerAct.completeRequestAction(a)).toEqual({ error: "Demande introuvable." });
    }
    as(partnerUser.headers);
    expect(await partnerAct.acceptRequestAction(c)).toEqual({ error: "Demande introuvable." });
    // Not a partner at all: an associé, an owner, a guest, nobody.
    for (const h of [admin.headers, (await member("OWNER", sigma, false)).headers, (await member("GUEST", null, false)).headers, new Headers()]) {
      as(h);
      expect((await partnerAct.acceptRequestAction(a)).error).toMatch(/introuvable|Connectez-vous/);
    }
    expect((await db.serviceRequest.findUniqueOrThrow({ where: { id: a } })).status).toBe("SENT_TO_PARTNER");
    expect((await db.serviceRequest.findUniqueOrThrow({ where: { id: c } })).status).toBe("SENT_TO_PARTNER");
  });

  it("a partner account gets no back-office page, action or API, nor the owner portal", async () => {
    as(partnerUser.headers);
    for (const s of ADMIN_SECTIONS) expect((await checkAccess(s.roles, { headers: partnerUser.headers })).ok, s.href).toBe(false);
    await expect(requireOwnerPage("/proprietaire", { headers: partnerUser.headers })).rejects.toMatchObject({ digest: expect.stringContaining(";404") });
    expect((await dashboardApi(new Request("http://localhost/api/admin/dashboard", { headers: partnerUser.headers }))).status).toBe(403);
    expect((await ownerStatementRoute(new Request("http://localhost/api/finances/statements/x", { headers: partnerUser.headers }), { params: Promise.resolve({ id: "x" }) })).status).toBe(404);
    expect((await conciergeAct.createPartnerAction({}, form({ name: "Pirate", type: "CAR", whatsapp: "+212600000999", preferredChannel: "WHATSAPP" }))).error).toMatch(/Accès refusé/);
    expect((await reqAct.markSentAction("x", "PORTAL")).error).toMatch(/Accès refusé/);
    expect((await reqAct.setPartnerPaidAction("x", true)).error).toMatch(/Accès refusé/);
  });

  it("row-level security alone keeps organization B's rows away from a partner account of organization A", async () => {
    const c = await request({ organizationId: otherOrg, bookingId: bookingOther, serviceId: serviceC, partnerId: partnerC, status: "SENT_TO_PARTNER" });
    const seen = await asWebRequest(async () => {
      const access = await checkAccess(["PARTNER"], { headers: partnerUser.headers });
      expect(access.ok).toBe(true);
      // No organizationId filter on purpose: the database alone must answer nothing of organization B.
      const req = await db.serviceRequest.findFirst({ where: { id: c } });
      const partnerRow = await db.partner.findFirst({ where: { id: partnerC } });
      const all = await db.serviceRequest.findMany({ where: { partnerId: partnerC } });
      return { req, partnerRow, all: all.length };
    });
    expect(seen).toEqual({ req: null, partnerRow: null, all: 0 });
    // And B's partner account, in its own request, sees B's row but nothing of A.
    const own = await asWebRequest(async () => {
      expect((await checkAccess(["PARTNER"], { headers: partnerCUser.headers })).ok).toBe(true);
      return { c: !!(await db.serviceRequest.findFirst({ where: { id: c } })), a: await db.serviceRequest.count({ where: { partnerId: partnerA } }) };
    });
    expect(own).toEqual({ c: true, a: 0 });
  });
});

describe("assignment, notifications, statements and payment", () => {
  it("assigning in the partner's space needs an access and e-mails it a link, without the guest's contact or Sigma's price", async () => {
    const forB = await request({ organizationId: sigma, bookingId: bookingSigma, serviceId: serviceB, partnerId: partnerB, status: "NEW" });
    await db.user.update({ where: { id: partnerBUser.id }, data: { deactivatedAt: new Date() } });
    try {
      expect((await reqAct.markSentAction(forB, "PORTAL")).error).toMatch(/pas encore d'accès/);
    } finally {
      await db.user.update({ where: { id: partnerBUser.id }, data: { deactivatedAt: null } });
    }
    const forA = await request({ organizationId: sigma, bookingId: bookingSigma, serviceId: serviceA, partnerId: partnerA, status: "NEW" });
    expect(await reqAct.markSentAction(forA, "PORTAL")).toEqual({ message: "Message envoyé au partenaire." });
    expect(await db.serviceRequest.findUniqueOrThrow({ where: { id: forA } })).toMatchObject({ status: "SENT_TO_PARTNER", sentVia: "PORTAL" });
    const mail = sent.find((n) => n.kind === "service_request.partner_portal")!;
    expect(mail.to.email).toBe(PARTNER_EMAIL);
    expect(mail.text).toContain(`/partenaire/demandes/${forA}`);
    // No amount at all (neither the sale price nor the margin), no guest name or contact.
    for (const secret of ["MAD", "Fernández", "Lucía", GUEST_PHONE, GUEST_EMAIL]) expect(mail.text).not.toContain(secret);
    // Sent another way (WhatsApp), the partner's accesses are told too.
    sent.length = 0;
    const other = await request({ organizationId: sigma, bookingId: bookingSigma, serviceId: serviceA, partnerId: partnerA, status: "NEW" });
    await reqAct.markSentAction(other, "WHATSAPP");
    expect(sent.filter((n) => n.kind === "service_request.partner_portal").map((n) => n.to.email)).toEqual([PARTNER_EMAIL]);
  });

  it("the monthly statement: the month's services done with the partner's amounts, the total, paid and due; a PDF for the partner only", async () => {
    const d1 = await request({ organizationId: sigma, bookingId: bookingSigma, serviceId: serviceA, partnerId: partnerA, status: "DONE", day: `${PAST}-03` });
    const d2 = await request({ organizationId: sigma, bookingId: bookingSigma, serviceId: serviceA, partnerId: partnerA, status: "DONE", day: `${PAST}-28`, paid: true });
    await request({ organizationId: sigma, bookingId: bookingSigma, serviceId: serviceB, partnerId: partnerB, status: "DONE", day: `${PAST}-10` });
    await request({ organizationId: sigma, bookingId: bookingSigma, serviceId: serviceA, partnerId: partnerA, status: "CONFIRMED", day: `${PAST}-12` });
    const v = { organizationId: sigma, partnerId: partnerA };
    const s = (await portal.partnerStatement(v, PAST))!;
    expect(s.lines.map((l) => l.id)).toEqual([d1, d2]);
    expect(s).toMatchObject({ count: 2, totalCents: 132_000, paidCents: 66_000, dueCents: 66_000 });
    expect(await portal.partnerStatement(v, "2025-13")).toBeNull();
    expect((await portal.partnerMonths(v)).find((m) => m.month === PAST)).toMatchObject({ count: 2, dueCents: 66_000 });

    const call = (h: Headers, month = PAST) => pdfRoute(new Request(`http://localhost/partenaire/releves/${month}/pdf`, { headers: h }), { params: Promise.resolve({ mois: month }) });
    const res = await call(partnerUser.headers);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    const text = pdfText(new Uint8Array(await res.arrayBuffer()));
    expect(text).toContain("1 320,00 MAD");
    expect(text).toContain("660,00 MAD");
    expect(text).not.toContain("900,00");
    // Partner B's statement of the same month only has B's service; associés, owners, anonymous: 404.
    const textB = pdfText(new Uint8Array(await (await call(partnerBUser.headers)).arrayBuffer()));
    expect(textB).toContain("660,00 MAD");
    expect(textB).not.toContain("1 320,00");
    for (const h of [admin.headers, (await member("OWNER", sigma, false)).headers, new Headers()]) expect((await call(h)).status).toBe(404);
    expect((await call(partnerUser.headers, "2025-13")).status).toBe(404);
  });

  it("the associé marks a month paid (only this partner's unpaid services done in it), audited; the partner sees it paid", async () => {
    const before = (await partnerPortalAdmin(admin.actor, partnerA)).months.find((m) => m.month === PAST)!;
    expect(before.dueCents).toBe(66_000);
    expect(await portalAct.markPartnerMonthPaidAction(partnerA, PAST)).toEqual({ message: expect.stringMatching(/^1 prestation\(s\) marquée\(s\) payée\(s\)\. 660\sMAD$/) });
    expect((await portal.partnerStatement({ organizationId: sigma, partnerId: partnerA }, PAST))!.dueCents).toBe(0);
    expect((await portal.partnerStatement({ organizationId: sigma, partnerId: partnerB }, PAST))!.dueCents).toBe(66_000);
    expect(await db.auditLog.count({ where: { action: "service_request.partner_paid", details: { path: ["partnerId"], equals: partnerA } } })).toBe(1);
    // Another organization's associé: the partner is « introuvable »; a malformed month is refused.
    as(otherAdmin.headers);
    expect((await portalAct.markPartnerMonthPaidAction(partnerB, PAST)).error).toBe("Partenaire introuvable.");
    as(admin.headers);
    expect((await portalAct.markPartnerMonthPaidAction(partnerA, "2025-6")).error).toBe("Mois invalide.");
    // Per request too, and only on a request done.
    const open = await request({ organizationId: sigma, bookingId: bookingSigma, serviceId: serviceA, partnerId: partnerA, status: "CONFIRMED" });
    expect((await reqAct.setPartnerPaidAction(open, true)).error).toMatch(/réalisée/);
    await expect(db.serviceRequest.update({ where: { id: open }, data: { partnerPaidAt: new Date(), partnerPaidById: admin.id } })).rejects.toThrow(/service_requests_partner_paid_check/);
  });

  it("removing an access signs the partner out of their space; the language switch keeps portal pages only", async () => {
    const extra = await partnerAccount(sigma, partnerA);
    expect(await portalAct.revokePartnerAccessAction(partnerA, extra.id)).toEqual({ message: "Accès retiré." });
    expect((await checkAccess(["PARTNER"], { headers: extra.headers })).ok).toBe(false);
    // Another partner's account through this partner's page: « introuvable ».
    expect((await portalAct.revokePartnerAccessAction(partnerA, partnerBUser.id)).error).toBe("Accès introuvable.");
    const go = async (q: string) => (await langRoute(new Request(`http://localhost/partenaire/langue?${q}`))).headers;
    expect((await go("l=ar&retour=/partenaire/releves")).get("location")).toBe("http://localhost/partenaire/releves");
    expect((await go("l=ar&retour=/partenaire/releves")).get("set-cookie")).toContain("sigma_partner_lang=ar");
    expect((await go("l=ar&retour=/admin")).get("location")).toBe("http://localhost/partenaire");
    expect((await go("l=xx")).get("set-cookie")).toBeNull();
  });
});
