import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/generated/prisma/enums";

/**
 * V2-6, services aux résidents, through the real functions, actions and routes, with row-level security on
 * (runInOrganization: the code under test is confined to its organization as in a request).
 *
 * Flow: the catalogue (organization parameters); a resident asks for a maintenance job with a photo → the associés get it
 * → devis (lines, totals, margin) → the resident accepts online → scheduled with an agent → the agent's task (check-list,
 * photos) done → the request is DONE, posted to the organization's journal (RESIDENT_SERVICE, margin and cost, for no
 * home and no owner), the resident e-mailed with the report PDF and sees the report; a job given to a partner, done
 * from the partner's space with photos; gas bottles and a cleaning priced by the catalogue, scheduled at once with their
 * task, cancelled within / after the notice; a remote-monitoring plan whose visit report is e-mailed.
 *
 * Billing: nothing is ever written to the copropriété's accounts (copro_*), and the database refuses a resident's entry
 * on a home or an owner.
 *
 * Isolation: another resident (same copropriété), another copropriété, another organization, a partner who was not given
 * the job (and the partner who was: never the sale price, the margin or the resident's contact), roles without the
 * section, and the database alone (RLS).
 */
const ctx = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => ctx.headers,
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), updateTag: vi.fn(), refresh: vi.fn() }));

const { db } = await import("@/lib/server/db");
const { runInOrganization, runWithoutScope } = await import("@/lib/server/db-scope");
const setup = await import("@/lib/server/syndic/setup");
const catalog = await import("@/lib/server/resident/catalog");
const requests = await import("@/lib/server/resident/requests");
const views = await import("@/lib/server/resident/views");
const plans = await import("@/lib/server/resident/plans");
const partner = await import("@/lib/server/resident/partner");
const tasks = await import("@/lib/server/operations/tasks");
const { checkAccess, requireAdminAction } = await import("@/lib/server/authz");
const { adminSection } = await import("@/lib/admin/sections");
const { setNotifier } = await import("@/lib/notifications");
const staffActions = await import("@/app/admin/services-residents/actions");
const portalActions = await import("@/app/copropriete/actions");
const { GET: reportRoute } = await import("@/app/copropriete/[id]/services/[requestId]/rapport/route");
const { GET: photoRoute } = await import("@/app/copropriete/[id]/services/[requestId]/photos/[photoId]/route");
const { GET: partnerPhotoRoute } = await import("@/app/partenaire/interventions/[id]/photos/[photoId]/route");
const { sigmaOrgId } = await import("./helpers");
const { signedInMember } = await import("./staff");
const { pdfText } = await import("../support/pdf-text");

type Authorized = import("@/lib/server/authz").Authorized;
type Notification = import("@/lib/notifications").Notification;
type Viewer = { userId: string; organizationId: string };

const sigma = await sigmaOrgId();
const TAG = `RS${Date.now()}`;
const sent: Notification[] = [];
const createdUsers: string[] = [];
let otherOrg: string;
let admin: Member;
let agent: Member;
let agent2: Member;
let otherAdmin: Member;
let c1: Member; // owns L1 (copropriété A) and B1 (copropriété B)
let c2: Member; // owns L2 (copropriété A)
let cX: Member; // a resident of the other organization
let pA: Member & { partnerId: string };
let pB: Member & { partnerId: string };
let coproA: string;
let coproB: string;
let coproX: string;
const lot: Record<string, string> = {};
const owner: Record<string, string> = {};
const offer: Record<string, string> = {};
let partnerA: string;
let partnerB: string;
let maintenanceId: string;
let partnerJobId: string;
const requestIds: string[] = [];
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);

interface Member {
  id: string;
  headers: Headers;
  actor: Authorized;
  v: Viewer;
}

const inSigma = <T,>(fn: () => Promise<T>) => runInOrganization(sigma, fn);
const as = (h: Headers) => {
  ctx.headers = h;
};
function form(values: Record<string, string | string[]>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysFromNow = (n: number) => iso(new Date(Date.now() + n * 86_400_000));

async function member(role: Role, organizationId: string, opts: { twoFactor?: boolean; partnerId?: string } = {}): Promise<Member> {
  const twoFactor = opts.twoFactor ?? (role === "ADMIN" || role === "AGENT");
  const m = await signedInMember({ role, organizationId, twoFactor, name: `${role} ${TAG}`, partnerId: opts.partnerId });
  createdUsers.push(m.user.id);
  return { id: m.user.id, headers: m.headers, actor: { user: { id: m.user.id, name: m.user.name, email: m.user.email, role, twoFactorEnabled: twoFactor, ...(opts.partnerId && { partnerId: opts.partnerId }) }, organizationId }, v: { userId: m.user.id, organizationId } };
}

const copro = (o: Authorized, name: string) => setup.createCopropriete(o, { name, address: "12 avenue de test", city: "Marrakech", generalTotal: 1000 });

beforeAll(async () => {
  setNotifier({ name: "test", channels: ["email"], send: async (n) => (sent.push(n), { delivered: true, channel: "email" }) });
  otherOrg = (await db.organization.create({ data: { name: "Autre gestionnaire", slug: `rs-${TAG.toLowerCase()}` } })).id;
  admin = await member("ADMIN", sigma);
  agent = await member("AGENT", sigma);
  agent2 = await member("AGENT", sigma);
  otherAdmin = await member("ADMIN", otherOrg);
  c1 = await member("COOWNER", sigma);
  c2 = await member("COOWNER", sigma);
  cX = await member("COOWNER", otherOrg);
  partnerA = (await db.partner.create({ data: { organizationId: sigma, name: `Plombier A ${TAG}`, type: "OTHER", phone: "+212600000001", preferredChannel: "PHONE" } })).id;
  partnerB = (await db.partner.create({ data: { organizationId: sigma, name: `Plombier B ${TAG}`, type: "OTHER", phone: "+212600000002", preferredChannel: "PHONE" } })).id;
  pA = { ...(await member("PARTNER", sigma, { partnerId: partnerA })), partnerId: partnerA };
  pB = { ...(await member("PARTNER", sigma, { partnerId: partnerB })), partnerId: partnerB };
  await inSigma(async () => {
    coproA = (await copro(admin.actor, `Résidence A ${TAG}`)).id;
    coproB = (await copro(admin.actor, `Résidence B ${TAG}`)).id;
    lot.L1 = (await setup.saveLot(admin.actor, coproA, { number: "L1", type: "APARTMENT", floor: 2, surfaceM2: 80, buildingId: null })).id;
    lot.L2 = (await setup.saveLot(admin.actor, coproA, { number: "L2", type: "APARTMENT", floor: 3, surfaceM2: 80, buildingId: null })).id;
    lot.B1 = (await setup.saveLot(admin.actor, coproB, { number: "B1", type: "APARTMENT", floor: null, surfaceM2: null, buildingId: null })).id;
    owner.o1 = (await setup.saveOwner(admin.actor, coproA, { name: `Résidente Un ${TAG}`, email: `r1-${TAG.toLowerCase()}@test.sigma.test`, phone: "+212611111111" })).id;
    owner.o2 = (await setup.saveOwner(admin.actor, coproA, { name: `Résident Deux ${TAG}`, email: `r2-${TAG.toLowerCase()}@test.sigma.test`, phone: "" })).id;
    owner.b1 = (await setup.saveOwner(admin.actor, coproB, { name: `Résidente Un ${TAG}`, email: `r1b-${TAG.toLowerCase()}@test.sigma.test`, phone: "" })).id;
    await setup.setOwnership(admin.actor, coproA, lot.L1, [{ ownerId: owner.o1, shareBps: 10_000 }]);
    await setup.setOwnership(admin.actor, coproA, lot.L2, [{ ownerId: owner.o2, shareBps: 10_000 }]);
    await setup.setOwnership(admin.actor, coproB, lot.B1, [{ ownerId: owner.b1, shareBps: 10_000 }]);
  });
  await db.coproOwner.update({ where: { id: owner.o1 }, data: { userId: c1.id } });
  await db.coproOwner.update({ where: { id: owner.b1 }, data: { userId: c1.id } });
  await db.coproOwner.update({ where: { id: owner.o2 }, data: { userId: c2.id } });
  await runInOrganization(otherOrg, async () => {
    coproX = (await copro(otherAdmin.actor, `Résidence X ${TAG}`)).id;
    lot.X1 = (await setup.saveLot(otherAdmin.actor, coproX, { number: "X1", type: "APARTMENT", floor: null, surfaceM2: null, buildingId: null })).id;
    owner.x1 = (await setup.saveOwner(otherAdmin.actor, coproX, { name: `Résident X ${TAG}`, email: "", phone: "" })).id;
    await setup.setOwnership(otherAdmin.actor, coproX, lot.X1, [{ ownerId: owner.x1, shareBps: 10_000 }]);
  });
  await db.coproOwner.update({ where: { id: owner.x1 }, data: { userId: cX.id } });
}, 90_000);

afterAll(async () => {
  setNotifier(undefined);
  const copros = [coproA, coproB, coproX].filter(Boolean);
  const ids = (await db.residentRequest.findMany({ where: { coproprieteId: { in: copros } }, select: { id: true } })).map((r) => r.id);
  // The journal is append-only: this file's entries are removed like the demo reset does (sigma.ledger_reset).
  await db.$transaction([db.$queryRaw`SELECT set_config('sigma.ledger_reset', 'on', true)`, db.financialEntry.deleteMany({ where: { residentRequestId: { in: ids } } })]);
  await db.copropriete.deleteMany({ where: { id: { in: copros } } });
  await db.residentOffer.deleteMany({ where: { id: { in: Object.values(offer) } } });
  await db.auditLog.deleteMany({ where: { OR: [{ organizationId: otherOrg }, { targetId: { in: [...ids, ...Object.values(offer), ...copros] } }, { actorId: { in: createdUsers } }] } });
  await db.user.deleteMany({ where: { id: { in: createdUsers } } });
  await db.partner.deleteMany({ where: { id: { in: [partnerA, partnerB].filter(Boolean) } } });
  await db.user.deleteMany({ where: { organizationId: otherOrg } });
  await db.organization.update({ where: { id: sigma }, data: { residentLeadHours: 24, residentCancelNoticeHours: 24, residentQuoteValidityDays: 15, residentSlots: [{ start: 540, end: 720 }, { start: 840, end: 1080 }] } });
  await db.organization.delete({ where: { id: otherOrg } });
}, 90_000);

describe("catalogue (organization parameters)", () => {
  it("associés set the services, prices and checks; nothing is shared between organizations", async () => {
    await inSigma(async () => {
      const base = { description: null, costCents: 0, durationMinutes: null, visitsPerMonth: null, checklist: [], active: true, position: 0 };
      offer.ac = (await catalog.saveOffer(admin.actor, null, { ...base, kind: "MAINTENANCE", label: { fr: `Climatisation ${TAG}`, ar: "التكييف" }, priceCents: null })).id;
      offer.gas = (await catalog.saveOffer(admin.actor, null, { ...base, kind: "GAS", label: { fr: `Butane 12 kg ${TAG}` }, priceCents: 6_000, costCents: 4_500 })).id;
      offer.clean = (await catalog.saveOffer(admin.actor, null, { ...base, kind: "CLEANING", label: { fr: `Ménage 2 h ${TAG}` }, priceCents: 20_000, costCents: 8_000, durationMinutes: 120 })).id;
      offer.mre = (await catalog.saveOffer(admin.actor, null, { ...base, kind: "MONITORING", label: { fr: `Suivi ${TAG}` }, priceCents: 25_000, costCents: 9_000, visitsPerMonth: 2 })).id;
      await expect(catalog.saveOffer(admin.actor, null, { ...base, kind: "GAS", label: { fr: "Perte" }, priceCents: 1_000, costCents: 2_000 })).rejects.toMatchObject({ code: "INVALID_PRICE" });
      await expect(catalog.saveOffer(admin.actor, null, { ...base, kind: "MAINTENANCE", label: { fr: "Prix" }, priceCents: 1_000 })).rejects.toMatchObject({ code: "INVALID_PRICE" });
      await expect(catalog.saveOffer(admin.actor, offer.gas, { ...base, kind: "CLEANING", label: { fr: "x" }, priceCents: 1, durationMinutes: 60 })).rejects.toMatchObject({ code: "INVALID_FIELD" });
      await catalog.updateResidentSettings(admin.actor, { leadHours: 24, cancelNoticeHours: 24, quoteValidityDays: 10, slots: [{ start: 540, end: 720 }, { start: 840, end: 1080 }] });
    });
    // The resident sees prices, never costs, in their language.
    const seen = await inSigma(() => catalog.residentOffers(sigma, "ar"));
    expect(seen.find((o) => o.id === offer.ac)).toMatchObject({ label: "التكييف", priceCents: null });
    expect(JSON.stringify(seen)).not.toContain("costCents");
    // Another organization's associé doesn't see or change them.
    expect((await runInOrganization(otherOrg, () => catalog.staffOffers(otherOrg))).map((o) => o.id)).not.toContain(offer.gas);
    await expect(runInOrganization(otherOrg, () => catalog.saveOffer(otherAdmin.actor, offer.gas, { kind: "GAS", label: { fr: "Volé" }, description: null, priceCents: 1, costCents: 0, durationMinutes: null, visitsPerMonth: null, checklist: [], active: true, position: 0 }))).rejects.toMatchObject({ status: 404 });
  });
});

describe("maintenance: request → devis → accepted → agent → done → report", () => {
  it("the resident asks for one of their apartments, with a photo; the associés are told", async () => {
    const r = await inSigma(() => requests.createRequestAsResident(c1.actor, c1.v, coproA, { kind: "MAINTENANCE", lotId: lot.L1, offerId: offer.ac, subject: "Clim en panne", description: "Plus de froid dans le salon." }, [PNG], "fr"));
    maintenanceId = r.id;
    requestIds.push(r.id);
    expect(await db.residentRequest.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ status: "NEW", saleTotalCents: null, coproOwnerId: owner.o1, locale: "fr" });
    expect(sent.some((n) => n.kind === "resident.staff_new" && n.text.includes("Clim en panne"))).toBe(true);
    expect(sent.some((n) => n.kind === "resident.received" && n.to.email === `r1-${TAG.toLowerCase()}@test.sigma.test`)).toBe(true);
    // Not on someone else's lot, not in a copropriété of which they aren't a member.
    await expect(inSigma(() => requests.createRequestAsResident(c1.actor, c1.v, coproA, { kind: "MAINTENANCE", lotId: lot.L2, offerId: offer.ac, description: "Chez le voisin" }))).rejects.toMatchObject({ code: "INVALID_LOT" });
    await expect(inSigma(() => requests.createRequestAsResident(c2.actor, c2.v, coproB, { kind: "MAINTENANCE", lotId: lot.B1, offerId: offer.ac, description: "Intrusion" }))).rejects.toMatchObject({ status: 404 });
    await expect(inSigma(() => requests.createRequestAsResident(c1.actor, c1.v, coproA, { kind: "MAINTENANCE", lotId: lot.L1, offerId: offer.gas, description: "Mauvais service" }))).rejects.toMatchObject({ code: "INVALID_OFFER" });
    // The action maps the errors in the resident's language.
    as(c1.headers);
    expect((await portalActions.requestServiceAction(coproA, "MAINTENANCE", {}, form({ lotId: lot.L1, offerId: offer.ac, description: "abc" }))).error).toBe("Décrivez le problème (5 à 4000 caractères).");
  });

  it("the associés send a devis (lines, total, cost, margin); the resident sees it without the cost", async () => {
    as(admin.headers);
    const res = await staffActions.sendQuoteAction(maintenanceId, {}, form({ label: ["Diagnostic", "Recharge de gaz R410", ""], qty: ["1", "2", ""], unit: ["150", "225,50", ""], cost: ["100", "150", ""] }));
    expect(res.error).toBeUndefined();
    const r = await db.residentRequest.findUniqueOrThrow({ where: { id: maintenanceId }, include: { quotes: true } });
    expect(r).toMatchObject({ status: "QUOTED", saleTotalCents: 60_100, costTotalCents: 40_000, marginCents: 20_100 });
    expect(r.quotes).toHaveLength(1);
    expect(sent.some((n) => n.kind === "resident.quote" && /601,00\sMAD/.test(n.text))).toBe(true);
    const mine = await inSigma(() => views.myRequest(c1.v, coproA, maintenanceId));
    expect(mine?.quotes[0]).toMatchObject({ totalCents: 60_100, answerable: true });
    expect(JSON.stringify(mine)).not.toMatch(/costUnitCents|costCents|marginCents|costTotalCents|internalNote/);
    // A second devis supersedes the first; only one waits for the answer.
    await inSigma(() => requests.sendQuote(admin.actor, maintenanceId, { lines: [{ label: "Diagnostic", quantity: 1, unitCents: 15_000, costUnitCents: 10_000 }, { label: "Recharge de gaz R410", quantity: 2, unitCents: 22_000, costUnitCents: 15_000 }], validUntil: null, note: "Remise accordée." }));
    const q = await db.residentQuote.findMany({ where: { requestId: maintenanceId }, orderBy: { number: "asc" } });
    expect(q.map((x) => [x.number, x.status, x.totalCents])).toEqual([[1, "SUPERSEDED", 60_100], [2, "SENT", 59_000]]);
    // A devis at a loss is refused.
    await expect(inSigma(() => requests.sendQuote(admin.actor, maintenanceId, { lines: [{ label: "x", quantity: 1, unitCents: 100, costUnitCents: 200 }], validUntil: null, note: "" }))).rejects.toMatchObject({ code: "INVALID_QUOTE" });
  });

  it("only the resident of the request answers; accepting it takes the devis' totals", async () => {
    const quote = await db.residentQuote.findFirstOrThrow({ where: { requestId: maintenanceId, status: "SENT" } });
    expect(await inSigma(() => views.myRequest(c2.v, coproA, maintenanceId))).toBeNull();
    await expect(inSigma(() => requests.acceptQuote(c2.actor, c2.v, coproA, maintenanceId, quote.id))).rejects.toMatchObject({ status: 404 });
    await expect(inSigma(() => requests.acceptQuote(c1.actor, c1.v, coproB, maintenanceId, quote.id))).rejects.toMatchObject({ status: 404 });
    as(c1.headers);
    expect(await portalActions.answerQuoteAction(coproA, maintenanceId, quote.id, true, {})).toMatchObject({ message: "Devis accepté : nous planifions l'intervention." });
    expect(await db.residentRequest.findUniqueOrThrow({ where: { id: maintenanceId } })).toMatchObject({ status: "ACCEPTED", saleTotalCents: 59_000, costTotalCents: 40_000, marginCents: 19_000 });
    expect(sent.some((n) => n.kind === "resident.staff_accepted")).toBe(true);
    // Answered once.
    await expect(inSigma(() => requests.declineQuote(c1.actor, c1.v, coproA, maintenanceId, quote.id))).rejects.toMatchObject({ code: "REQUEST_STATE" });
  });

  it("scheduled with an agent: an operations task with the check-list, only the assigned agent sees it", async () => {
    as(admin.headers);
    const day = daysFromNow(2);
    expect((await staffActions.scheduleAction(maintenanceId, {}, form({ day, start: "10:00", end: "12:00", assigneeId: agent.id, partnerId: "" }))).error).toBeUndefined();
    const task = await db.task.findFirstOrThrow({ where: { residentRequestId: maintenanceId }, include: { items: true } });
    expect(task).toMatchObject({ listingId: null, assigneeId: agent.id, type: "OTHER", status: "TODO" });
    expect(task.items.length).toBeGreaterThan(0);
    expect(await db.residentRequest.findUniqueOrThrow({ where: { id: maintenanceId } })).toMatchObject({ status: "SCHEDULED", startMinutes: 600, endMinutes: 720 });
    expect(sent.some((n) => n.kind === "resident.scheduled" && n.text.includes("10:00–12:00"))).toBe(true);
    const seen = await inSigma(() => tasks.getTask(agent.actor, task.id));
    expect(seen).toMatchObject({ listingId: null, resident: { requestId: maintenanceId, kind: "MAINTENANCE", phone: "+212611111111" } });
    expect(seen?.listingTitle).toContain("Lot L1");
    expect(await inSigma(() => tasks.getTask(agent2.actor, task.id))).toBeNull();
    expect((await inSigma(() => tasks.myTasks(agent.actor, new Date(`${day}T00:00:00Z`), new Date(`${daysFromNow(3)}T00:00:00Z`)))).map((t) => t.id)).toContain(task.id);
  });

  it("the agent finishes the task with photos: DONE, posted to the journal, the resident gets the report", async () => {
    const task = await db.task.findFirstOrThrow({ where: { residentRequestId: maintenanceId }, include: { items: true } });
    const coproBefore = await coproMoney();
    await inSigma(async () => {
      await tasks.startTask(agent.actor, task.id);
      for (const i of task.items) {
        await tasks.setItemChecked(agent.actor, task.id, i.id, true);
        if (i.requiresPhoto) await tasks.addTaskPhoto(agent.actor, task.id, i.id, PNG);
      }
      await db.task.update({ where: { id: task.id }, data: { fieldNotes: "Recharge faite, filtre nettoyé." } });
      await tasks.completeTask(agent.actor, task.id);
    });
    const r = await db.residentRequest.findUniqueOrThrow({ where: { id: maintenanceId } });
    expect(r).toMatchObject({ status: "DONE", workNote: "Recharge faite, filtre nettoyé." });
    expect(r.reportSentAt).not.toBeNull();
    const journal = await db.financialEntry.findMany({ where: { residentRequestId: maintenanceId } });
    expect(journal.map((e) => [e.kind, e.account, e.amountCents, e.listingId, e.ownerId]).sort()).toEqual([
      ["RESIDENT_SERVICE", "SERVICE_MARGIN", 19_000, null, null],
      ["RESIDENT_SERVICE", "SERVICE_PARTNER_COST", 40_000, null, null],
    ]);
    // Never the copropriété's money.
    expect(await coproMoney()).toEqual(coproBefore);
    const mail = sent.find((n) => n.kind === "resident.done" && n.subject.includes("Clim en panne"));
    expect(mail?.attachments?.[0]).toMatchObject({ contentType: "application/pdf" });
    expect(await pdfText(mail!.attachments![0].bytes)).toContain("Recharge faite");
    // A task done and billed is not reopened.
    await expect(inSigma(() => tasks.reopenTask(admin.actor, task.id))).rejects.toMatchObject({ code: "TASK_STATE" });
  });

  it("the resident sees the history, the check-list, the photos and the report; nobody else does", async () => {
    const mine = await inSigma(() => views.myRequest(c1.v, coproA, maintenanceId));
    expect(mine).toMatchObject({ status: "DONE", workNote: "Recharge faite, filtre nettoyé.", canCancel: false });
    expect(mine!.checklist.every((i) => i.checked)).toBe(true);
    expect(mine!.workPhotos.length).toBeGreaterThan(0);
    expect(mine!.requestPhotos).toHaveLength(1);
    const req = (h: Headers) => new Request("http://localhost:3100/x", { headers: h });
    const params = (p: Record<string, string>) => ({ params: Promise.resolve(p) }) as never;
    const pdf = await reportRoute(req(c1.headers), params({ id: coproA, requestId: maintenanceId }));
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect((await reportRoute(req(c2.headers), params({ id: coproA, requestId: maintenanceId }))).status).toBe(404);
    expect((await reportRoute(req(admin.headers), params({ id: coproA, requestId: maintenanceId }))).status).toBe(404);
    expect((await photoRoute(req(c1.headers), params({ id: coproA, requestId: maintenanceId, photoId: mine!.workPhotos[0] }))).status).toBe(200);
    expect((await photoRoute(req(c1.headers), params({ id: coproA, requestId: maintenanceId, photoId: mine!.requestPhotos[0] }))).status).toBe(200);
    expect((await photoRoute(req(c2.headers), params({ id: coproA, requestId: maintenanceId, photoId: mine!.requestPhotos[0] }))).status).toBe(404);
    expect((await photoRoute(req(cX.headers), params({ id: coproA, requestId: maintenanceId, photoId: mine!.requestPhotos[0] }))).status).toBe(404);
    // c1's other copropriété doesn't list it.
    expect((await inSigma(() => views.myRequests(c1.v, coproB))).map((r) => r.id)).not.toContain(maintenanceId);
    expect((await inSigma(() => views.myRequests(c2.v, coproA))).map((r) => r.id)).not.toContain(maintenanceId);
    // The payment is recorded by hand.
    await inSigma(() => requests.recordPayment(admin.actor, maintenanceId, "CASH"));
    expect(await db.residentRequest.findUniqueOrThrow({ where: { id: maintenanceId } })).toMatchObject({ paymentMethod: "CASH", paidById: admin.id });
  });
});

/** Every row of the copropriétés' accounts (calls, items, payments, reminders, invoices, budgets). */
async function coproMoney() {
  const where = { coproprieteId: { in: [coproA, coproB] } };
  return {
    calls: await db.coproCall.count({ where }),
    items: await db.coproCallItem.count({ where: { lot: { coproprieteId: { in: [coproA, coproB] } } } }),
    payments: await db.coproPayment.count({ where }),
    reminders: await db.coproReminder.count({ where }),
    invoices: await db.coproInvoice.count({ where }),
    budgets: await db.coproBudget.count({ where }),
  };
}

describe("a job given to a partner", () => {
  it("the partner sees only their job, their price, never the sale price, the margin or the resident's contact", async () => {
    const r = await inSigma(() => requests.createRequestAsResident(c1.actor, c1.v, coproA, { kind: "MAINTENANCE", lotId: lot.L1, offerId: offer.ac, description: "Fuite sous l'évier." }));
    partnerJobId = r.id;
    requestIds.push(r.id);
    await inSigma(async () => {
      const q = await requests.sendQuote(admin.actor, r.id, { lines: [{ label: "Siphon", quantity: 1, unitCents: 30_000, costUnitCents: 21_000 }], validUntil: daysFromNow(5), note: "" });
      await requests.acceptQuote(c1.actor, c1.v, coproA, r.id, q.quoteId);
      await requests.scheduleRequest(admin.actor, r.id, { day: daysFromNow(3), start: 540, end: 660, assigneeId: null, partnerId: partnerA });
    });
    expect(await db.task.count({ where: { residentRequestId: r.id } })).toBe(0);
    expect(sent.some((n) => n.kind === "resident.partner_job" && n.text.includes(`/partenaire/interventions/${r.id}`))).toBe(true);
    const job = await inSigma(() => partner.partnerJob(pA.actor.user.partnerId ? { userId: pA.id, organizationId: sigma, partnerId: partnerA } : (null as never), r.id));
    expect(job).toMatchObject({ partnerTotalCents: 21_000, canComplete: true, residentFirstName: "Résidente" });
    const text = JSON.stringify(job);
    expect(text).not.toMatch(/30000|30 000|saleTotal|margin|r1-|\+2126/);
    expect(await inSigma(() => partner.partnerJob({ userId: pB.id, organizationId: sigma, partnerId: partnerB }, r.id))).toBeNull();
    expect((await inSigma(() => partner.partnerJobs({ userId: pB.id, organizationId: sigma, partnerId: partnerB }))).upcoming).toEqual([]);
    expect(await runInOrganization(otherOrg, () => partner.partnerJob({ userId: pA.id, organizationId: otherOrg, partnerId: partnerA }, r.id))).toBeNull();
    await expect(inSigma(() => partner.completeJob({ userId: pB.id, organizationId: sigma, partnerId: partnerB }, r.id, "", [PNG]))).rejects.toMatchObject({ status: 404 });
  });

  it("the partner confirms it done with photos: DONE, posted, the resident told; the photos are theirs to see", async () => {
    const v = { userId: pA.id, organizationId: sigma, partnerId: partnerA };
    await expect(inSigma(() => partner.completeJob(v, partnerJobId, "Siphon changé", []))).rejects.toMatchObject({ code: "PHOTO_REQUIRED" });
    await inSigma(() => partner.completeJob(v, partnerJobId, "Siphon changé", [PNG]));
    expect(await db.residentRequest.findUniqueOrThrow({ where: { id: partnerJobId } })).toMatchObject({ status: "DONE", workNote: "Siphon changé" });
    expect((await db.financialEntry.findMany({ where: { residentRequestId: partnerJobId } })).map((e) => [e.account, e.amountCents]).sort()).toEqual([["SERVICE_MARGIN", 9_000], ["SERVICE_PARTNER_COST", 21_000]]);
    expect(sent.some((n) => n.kind === "resident.done" && n.text.includes(partnerJobId))).toBe(true);
    const job = await inSigma(() => partner.partnerJob(v, partnerJobId));
    expect(job?.workPhotos).toHaveLength(1);
    const params = { params: Promise.resolve({ id: partnerJobId, photoId: job!.workPhotos[0] }) } as never;
    expect((await partnerPhotoRoute(new Request("http://localhost:3100/x", { headers: pA.headers }), params)).status).toBe(200);
    const params2 = { params: Promise.resolve({ id: partnerJobId, photoId: job!.workPhotos[0] }) } as never;
    expect((await partnerPhotoRoute(new Request("http://localhost:3100/x", { headers: pB.headers }), params2)).status).toBe(404);
    // Done twice: refused.
    await expect(inSigma(() => partner.completeJob(v, partnerJobId, "", [PNG]))).rejects.toMatchObject({ code: "REQUEST_STATE" });
  });
});

describe("gas and cleaning, priced by the catalogue", () => {
  it("gas bottles: price × quantity, scheduled with its task at once; notice and quantity checked", async () => {
    const r = await inSigma(() => requests.createRequestAsResident(c1.actor, c1.v, coproA, { kind: "GAS", lotId: lot.L1, offerId: offer.gas, quantity: 3, day: daysFromNow(3), slot: 0 }, [], "ar"));
    requestIds.push(r.id);
    expect(await db.residentRequest.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ status: "SCHEDULED", quantity: 3, unitPriceCents: 6_000, saleTotalCents: 18_000, costTotalCents: 13_500, marginCents: 4_500, startMinutes: 540, endMinutes: 720, locale: "ar" });
    expect(await db.task.findFirstOrThrow({ where: { residentRequestId: r.id } })).toMatchObject({ assigneeId: null, status: "TODO" });
    // The resident's e-mail is in their language.
    expect(sent.find((n) => n.kind === "resident.scheduled" && n.text.includes("Butane"))?.subject).toMatch(/[؀-ۿ]/);
    await expect(inSigma(() => requests.createRequestAsResident(c1.actor, c1.v, coproA, { kind: "GAS", lotId: lot.L1, offerId: offer.gas, quantity: 11, day: daysFromNow(3), slot: 0 }))).rejects.toMatchObject({ code: "INVALID_QUANTITY" });
    await expect(inSigma(() => requests.createRequestAsResident(c1.actor, c1.v, coproA, { kind: "GAS", lotId: lot.L1, offerId: offer.gas, quantity: 1, day: daysFromNow(0), slot: 0 }))).rejects.toMatchObject({ code: "TOO_SOON" });
    await expect(inSigma(() => requests.createRequestAsResident(c1.actor, c1.v, coproA, { kind: "GAS", lotId: lot.L1, offerId: offer.gas, quantity: 1, day: daysFromNow(3), slot: 7 }))).rejects.toMatchObject({ code: "INVALID_SLOT" });
    // Cancelled by the resident within the notice: its task too.
    await inSigma(() => requests.cancelAsResident(c1.actor, c1.v, coproA, r.id));
    expect(await db.residentRequest.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ status: "CANCELLED" });
    expect(await db.task.findFirstOrThrow({ where: { residentRequestId: r.id } })).toMatchObject({ status: "CANCELLED" });
  });

  it("cleaning: the package's duration; after the cancellation notice only the team cancels", async () => {
    const r = await inSigma(() => requests.createRequestAsResident(c1.actor, c1.v, coproA, { kind: "CLEANING", lotId: lot.L1, offerId: offer.clean, day: daysFromNow(2), slot: 1 }));
    requestIds.push(r.id);
    expect(await db.residentRequest.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ status: "SCHEDULED", startMinutes: 840, endMinutes: 960, saleTotalCents: 20_000 });
    await inSigma(() => catalog.updateResidentSettings(admin.actor, { leadHours: 24, cancelNoticeHours: 720, quoteValidityDays: 10, slots: [{ start: 540, end: 720 }, { start: 840, end: 1080 }] }));
    await expect(inSigma(() => requests.cancelAsResident(c1.actor, c1.v, coproA, r.id))).rejects.toMatchObject({ code: "TOO_LATE" });
    expect((await inSigma(() => views.myRequest(c1.v, coproA, r.id)))).toMatchObject({ canCancel: false, tooLateToCancel: true });
    await inSigma(() => requests.cancelAsStaff(admin.actor, r.id, "Agent indisponible"));
    expect(await db.residentRequest.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ status: "CANCELLED", cancelReason: "Agent indisponible" });
    expect(await db.financialEntry.count({ where: { residentRequestId: r.id } })).toBe(0);
    await inSigma(() => catalog.updateResidentSettings(admin.actor, { leadHours: 24, cancelNoticeHours: 24, quoteValidityDays: 10, slots: [{ start: 540, end: 720 }, { start: 840, end: 1080 }] }));
  });
});

describe("remote monitoring", () => {
  it("a plan per apartment, visits planned with their task; the visit report is e-mailed after the agent's visit", async () => {
    as(c1.headers);
    expect((await portalActions.subscribePlanAction(coproA, {}, form({ lotId: lot.L1, offerId: offer.mre, notes: "Arroser les plantes" }))).message).toBeTruthy();
    const plan = await db.residentPlan.findFirstOrThrow({ where: { lotId: lot.L1, endedOn: null } });
    expect(plan).toMatchObject({ visitsPerMonth: 2, visitPriceCents: 25_000, visitCostCents: 9_000 });
    const visit = await db.residentRequest.findFirstOrThrow({ where: { planId: plan.id }, include: { task: { include: { items: true } } } });
    requestIds.push(visit.id);
    expect(visit).toMatchObject({ kind: "MONITORING", status: "SCHEDULED", saleTotalCents: 25_000, description: "Arroser les plantes" });
    expect(visit.task?.items.some((i) => i.requiresPhoto)).toBe(true);
    expect((await portalActions.subscribePlanAction(coproA, {}, form({ lotId: lot.L1, offerId: offer.mre, notes: "" }))).error).toBe("Cet appartement a déjà un suivi actif.");
    // One open visit at a time.
    expect(await inSigma(() => plans.scheduleDueVisits(sigma))).toBe(0);
    // The visit (agent): every point ticked, photos, done → the visit report.
    await inSigma(async () => {
      await tasks.assignTask(admin.actor, visit.task!.id, agent.id);
      await tasks.startTask(agent.actor, visit.task!.id);
      for (const i of visit.task!.items) {
        await tasks.setItemChecked(agent.actor, visit.task!.id, i.id, true);
        if (i.requiresPhoto) await tasks.addTaskPhoto(agent.actor, visit.task!.id, i.id, PNG);
      }
      await tasks.completeTask(agent.actor, visit.task!.id);
    });
    const mail = sent.find((n) => n.kind === "resident.done" && n.text.includes(visit.id));
    expect(mail?.attachments?.[0].name).toMatch(/^rapport-de-visite-RS-/);
    expect(await pdfText(mail!.attachments![0].bytes)).toContain("Rapport de visite");
    const mine = await inSigma(() => plans.myPlans(c1.v, coproA, "fr"));
    expect(mine[0].reports.map((r) => r.id)).toContain(visit.id);
    expect(await inSigma(() => plans.myPlans(c2.v, coproA, "fr"))).toEqual([]);
    // The next visit, 15 days after this one, is created by the daily job when it comes within a week.
    expect(await inSigma(() => plans.scheduleDueVisits(sigma, daysFromNow(10)))).toBe(1);
    const next = await db.residentRequest.findFirstOrThrow({ where: { planId: plan.id, status: "SCHEDULED" } });
    requestIds.push(next.id);
    // Stopped by the resident: the visit not started is cancelled.
    await expect(inSigma(() => plans.endPlanAsResident(c2.actor, c2.v, coproA, plan.id))).rejects.toMatchObject({ status: 404 });
    await inSigma(() => plans.endPlanAsResident(c1.actor, c1.v, coproA, plan.id));
    expect(await db.residentRequest.findUniqueOrThrow({ where: { id: next.id } })).toMatchObject({ status: "CANCELLED" });
  });
});

describe("separation and isolation", () => {
  it("the journal holds resident services under RESIDENT_SERVICE only, never on a home or an owner (database check)", async () => {
    const kinds = await db.financialEntry.groupBy({ by: ["kind", "account"], where: { residentRequestId: { in: requestIds } }, _count: true });
    expect(kinds.every((k) => k.kind === "RESIDENT_SERVICE" && ["SERVICE_MARGIN", "SERVICE_PARTNER_COST"].includes(k.account))).toBe(true);
    const anyListing = await db.listing.findFirstOrThrow({ where: { organizationId: sigma }, select: { id: true } });
    await expect(db.financialEntry.create({ data: { organizationId: sigma, kind: "RESIDENT_SERVICE", account: "SERVICE_MARGIN", period: "2027-01", amountCents: 1, residentRequestId: maintenanceId, listingId: anyListing.id } })).rejects.toThrow();
    await expect(db.financialEntry.create({ data: { organizationId: sigma, kind: "SERVICE", account: "SERVICE_MARGIN", period: "2027-01", amountCents: 1, serviceRequestId: "x", residentRequestId: maintenanceId } })).rejects.toThrow();
    // A request on a lot its copropriétaire doesn't own is refused by the database.
    await expect(db.residentRequest.create({ data: { organizationId: sigma, coproprieteId: coproA, lotId: lot.L2, coproOwnerId: owner.o1, kind: "MAINTENANCE", title: "Intrus" } })).rejects.toThrow();
  });

  it("another organization sees nothing, by its functions and by the database alone (RLS)", async () => {
    expect((await runInOrganization(otherOrg, () => views.staffRequests(otherOrg))).items).toEqual([]);
    expect(await runInOrganization(otherOrg, () => views.staffRequest(otherOrg, maintenanceId))).toBeNull();
    await expect(runInOrganization(otherOrg, () => requests.sendQuote(otherAdmin.actor, maintenanceId, { lines: [{ label: "x", quantity: 1, unitCents: 1, costUnitCents: 0 }], validUntil: null, note: "" }))).rejects.toMatchObject({ status: 404 });
    // The other organization's resident: no membership of copropriété A.
    await expect(runInOrganization(otherOrg, () => views.myRequests(cX.v, coproA))).rejects.toMatchObject({ status: 404 });
    const seen = await runInOrganization(otherOrg, async () => ({
      requests: await db.residentRequest.count({ where: { id: { in: requestIds } } }),
      quotes: await db.residentQuote.count({ where: { requestId: maintenanceId } }),
      files: await db.residentFile.count({ where: { requestId: maintenanceId } }),
      offers: await db.residentOffer.count({ where: { id: { in: Object.values(offer) } } }),
      plans: await db.residentPlan.count({ where: { coproprieteId: coproA } }),
    }));
    expect(seen).toEqual({ requests: 0, quotes: 0, files: 0, offers: 0, plans: 0 });
    expect(await runWithoutScope(() => db.residentRequest.count())).toBe(0);
    await expect(runInOrganization(otherOrg, () => db.residentOffer.create({ data: { organizationId: sigma, kind: "GAS", label: { fr: "Intrus" }, priceCents: 1 } }))).rejects.toThrow();
    // Sigma's associés see their own.
    expect((await inSigma(() => views.staffRequests(sigma, { status: undefined }))).items.map((r) => r.id)).toEqual(expect.arrayContaining(requestIds));
  });

  it("the section is for associés: agents, residents, partners and another organization's associés are refused", async () => {
    const roles = adminSection("/admin/services-residents").roles;
    expect(roles).toEqual(["ADMIN"]);
    for (const m of [agent, c1, pA]) expect((await checkAccess(roles, { headers: m.headers })).ok).toBe(false);
    as(c1.headers);
    await expect(requireAdminAction("/admin/services-residents")).rejects.toMatchObject({ status: 403 });
    expect((await staffActions.cancelAction(maintenanceId, {}, form({ reason: "x" }))).error).toBeTruthy();
    as(agent.headers);
    expect((await staffActions.sendQuoteAction(partnerJobId, {}, form({ label: "x", qty: "1", unit: "1", cost: "0" }))).error).toBeTruthy();
    as(otherAdmin.headers);
    expect((await staffActions.paymentAction(partnerJobId, {}, form({ method: "CASH" }))).error).toBe("Demande introuvable.");
    expect(await db.residentRequest.findUniqueOrThrow({ where: { id: partnerJobId } })).toMatchObject({ paidAt: null });
    // A staff member is not a resident.
    as(admin.headers);
    expect((await portalActions.requestServiceAction(coproA, "GAS", {}, form({ lotId: lot.L1, offerId: offer.gas, quantity: "1", day: daysFromNow(3), slot: "0" }))).error).toBeTruthy();
  });
});
