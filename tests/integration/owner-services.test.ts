import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/generated/prisma/enums";

/**
 * V2 completion — the residents' services opened to the owners of the homes the organization manages (OWNER role, owner
 * portal), through the real functions, actions and routes, with row-level security on.
 *
 * Flow: the owner asks for a maintenance job at one of their homes → devis → they accept → the job is given to a
 * partner → done → report. Billing, chosen by an associé per request: paid directly, or deducted from the owner's next
 * statement as a rebilled expense (validated at once, or sent for the owner's approval above their threshold); the
 * statement's figures are checked. The partner's statement and amounts due include the jobs done for residents and
 * owners. Isolation: another owner, a copropriétaire, a partner without the job, another organization, the database.
 *
 * Also here: the organization's parameter « commission before / after a promo discount » through the real posting.
 */
const ctx = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => ctx.headers,
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), updateTag: vi.fn(), refresh: vi.fn() }));

const { db } = await import("@/lib/server/db");
const { runInOrganization } = await import("@/lib/server/db-scope");
const catalog = await import("@/lib/server/resident/catalog");
const requests = await import("@/lib/server/resident/requests");
const views = await import("@/lib/server/resident/views");
const { ownerScope } = await import("@/lib/server/resident/common");
const partnerJobs = await import("@/lib/server/resident/partner");
const tasks = await import("@/lib/server/operations/tasks");
const portal = await import("@/lib/server/partner/portal");
const partnerAdmin = await import("@/lib/server/partner/admin");
const statements = await import("@/lib/server/finance/statements");
const expenses = await import("@/lib/server/finance/expenses");
const { decideExpenseApproval, pendingApprovals } = await import("@/lib/server/quality/approvals");
const { syncBookingFinance } = await import("@/lib/finance/post");
const { saveFinanceSettings, getFinanceSettings } = await import("@/lib/server/finance/ledger");
const { setNotifier } = await import("@/lib/notifications");
const staffActions = await import("@/app/admin/services-residents/actions");
const ownerActions = await import("@/app/proprietaire/services/actions");
const { GET: reportRoute } = await import("@/app/proprietaire/services/[requestId]/rapport/route");
const { GET: photoRoute } = await import("@/app/proprietaire/services/[requestId]/photos/[photoId]/route");
const { GET: statementPdfRoute } = await import("@/app/partenaire/releves/[mois]/pdf/route");
const { localMonth } = await import("@/lib/finance/months");
const { sigmaOrgId } = await import("./helpers");
const { signedInMember } = await import("./staff");
const { pdfText } = await import("../support/pdf-text");

type Authorized = import("@/lib/server/authz").Authorized;
type Notification = import("@/lib/notifications").Notification;
interface Member {
  id: string;
  headers: Headers;
  actor: Authorized;
  v: { userId: string; organizationId: string };
}

const sigma = await sigmaOrgId();
const TAG = `OS${Date.now()}`;
const sent: Notification[] = [];
const createdUsers: string[] = [];
const homes: string[] = [];
const offer: Record<string, string> = {};
const requestIds: string[] = [];
let otherOrg: string;
let admin: Member;
let agent: Member;
let otherAdmin: Member;
let ownerA: Member;
let ownerB: Member;
let ownerX: Member;
let coowner: Member;
let pA: Member;
let pB: Member;
let partnerA: string;
let partnerB: string;
let homeA: string;
let homeB: string;
let homeX: string;
let maintenanceId: string;
let gasId: string;
let directId: string;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
const MONTH = localMonth(new Date());

const inSigma = <T,>(fn: () => Promise<T>) => runInOrganization(sigma, fn);
const as = (h: Headers) => {
  ctx.headers = h;
};
function form(values: Record<string, string | string[]>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
}
const todayIso = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Casablanca" }).format(new Date());
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

async function member(role: Role, organizationId: string, opts: { partnerId?: string } = {}): Promise<Member> {
  const twoFactor = role === "ADMIN" || role === "AGENT";
  const m = await signedInMember({ role, organizationId, twoFactor, name: `${role} ${TAG}`, partnerId: opts.partnerId });
  createdUsers.push(m.user.id);
  return { id: m.user.id, headers: m.headers, actor: { user: { id: m.user.id, name: m.user.name, email: m.user.email, role, twoFactorEnabled: twoFactor, ...(opts.partnerId && { partnerId: opts.partnerId }) }, organizationId }, v: { userId: m.user.id, organizationId } };
}

async function makeHome(organizationId: string, ownerId: string, title: string) {
  const place = await db.place.findFirstOrThrow({ where: { slug: "medina" } });
  const l = await db.listing.create({ data: { title, description: "x", organizationId, placeId: place.id, ownerId, address: `Derb ${TAG}`, city: "Marrakech", lat: 31.63, lng: -7.99, maxGuests: 4, minNights: 1, priceCents: 100_000, cleaningFeeCents: 20_000, commissionBps: 2000 } });
  homes.push(l.id);
  return l.id;
}

const journalOf = (requestId: string) => db.financialEntry.findMany({ where: { residentRequestId: requestId }, select: { kind: true, account: true, amountCents: true, ownerId: true, listingId: true }, orderBy: { seq: "asc" } });
const expenseEntries = (expenseId: string) => db.financialEntry.findMany({ where: { expenseId }, select: { kind: true, account: true, amountCents: true, ownerId: true, listingId: true }, orderBy: { seq: "asc" } });

beforeAll(async () => {
  setNotifier({ name: "test", channels: ["email", "whatsapp"], send: async (n) => (sent.push(n), { delivered: true, channel: "email" }) });
  otherOrg = (await db.organization.create({ data: { name: "Autre gestionnaire", slug: `os-${TAG.toLowerCase()}` } })).id;
  admin = await member("ADMIN", sigma);
  agent = await member("AGENT", sigma);
  otherAdmin = await member("ADMIN", otherOrg);
  ownerA = await member("OWNER", sigma);
  ownerB = await member("OWNER", sigma);
  ownerX = await member("OWNER", otherOrg);
  coowner = await member("COOWNER", sigma);
  partnerA = (await db.partner.create({ data: { organizationId: sigma, name: `Plombier A ${TAG}`, type: "OTHER", phone: "+212600000001", preferredChannel: "PHONE" } })).id;
  partnerB = (await db.partner.create({ data: { organizationId: sigma, name: `Plombier B ${TAG}`, type: "OTHER", phone: "+212600000002", preferredChannel: "PHONE" } })).id;
  pA = await member("PARTNER", sigma, { partnerId: partnerA });
  pB = await member("PARTNER", sigma, { partnerId: partnerB });
  homeA = await makeHome(sigma, ownerA.id, `Riad A ${TAG}`);
  homeB = await makeHome(sigma, ownerB.id, `Riad B ${TAG}`);
  homeX = await makeHome(otherOrg, ownerX.id, `Riad X ${TAG}`);
  await inSigma(async () => {
    const base = { description: null, costCents: 0, durationMinutes: null, visitsPerMonth: null, checklist: [], active: true, position: 0 };
    offer.fix = (await catalog.saveOffer(admin.actor, null, { ...base, kind: "MAINTENANCE", label: { fr: `Plomberie ${TAG}`, en: `Plumbing ${TAG}` }, priceCents: null })).id;
    offer.gas = (await catalog.saveOffer(admin.actor, null, { ...base, kind: "GAS", label: { fr: `Butane ${TAG}` }, priceCents: 6_000, costCents: 4_500 })).id;
    offer.clean = (await catalog.saveOffer(admin.actor, null, { ...base, kind: "CLEANING", label: { fr: `Ménage ${TAG}` }, priceCents: 20_000, costCents: 8_000, durationMinutes: 120 })).id;
    await catalog.updateResidentSettings(admin.actor, { leadHours: 0, cancelNoticeHours: 0, quoteValidityDays: 10, slots: [{ start: 1380, end: 1439 }] });
  });
}, 90_000);

afterAll(async () => {
  setNotifier(undefined);
  const ids = (await db.residentRequest.findMany({ where: { listingId: { in: homes } }, select: { id: true, expenseId: true } }));
  const expenseIds = (await db.expense.findMany({ where: { listingId: { in: homes } }, select: { id: true } })).map((e) => e.id);
  const bookingIds = (await db.booking.findMany({ where: { listingId: { in: homes } }, select: { id: true } })).map((b) => b.id);
  // The journal is append-only and validated expenses immutable: removed like the demo reset does (sigma.ledger_reset).
  await db.$transaction([
    db.$queryRaw`SELECT set_config('sigma.ledger_reset', 'on', true)`,
    db.financialEntry.deleteMany({ where: { OR: [{ residentRequestId: { in: ids.map((r) => r.id) } }, { expenseId: { in: expenseIds } }, { bookingId: { in: bookingIds } }] } }),
    db.task.deleteMany({ where: { residentRequestId: { in: ids.map((r) => r.id) } } }),
    db.residentRequest.deleteMany({ where: { id: { in: ids.map((r) => r.id) } } }),
    db.expense.deleteMany({ where: { id: { in: expenseIds } } }),
    db.booking.deleteMany({ where: { id: { in: bookingIds } } }),
  ]);
  await db.ownerSettings.deleteMany({ where: { ownerId: { in: createdUsers } } });
  await db.listing.deleteMany({ where: { id: { in: homes } } });
  await db.residentOffer.deleteMany({ where: { id: { in: Object.values(offer) } } });
  await db.auditLog.deleteMany({ where: { OR: [{ organizationId: otherOrg }, { actorId: { in: createdUsers } }, { targetId: { in: [...ids.map((r) => r.id), ...expenseIds] } }] } });
  await db.user.deleteMany({ where: { id: { in: createdUsers } } });
  await db.partner.deleteMany({ where: { id: { in: [partnerA, partnerB].filter(Boolean) } } });
  await db.organization.update({ where: { id: sigma }, data: { residentLeadHours: 24, residentCancelNoticeHours: 24, residentQuoteValidityDays: 15, residentSlots: [{ start: 540, end: 720 }, { start: 840, end: 1080 }], financePromoBase: "AFTER_DISCOUNT" } });
  await db.organization.delete({ where: { id: otherOrg } });
}, 90_000);

describe("an owner asks for a service at a home the organization manages", () => {
  it("for their own homes only, from the owner portal; the associés are told", async () => {
    expect((await inSigma(() => requests.ownerHomes(ownerA.v))).map((h) => h.id)).toEqual([homeA]);
    as(ownerA.headers);
    const res = await ownerActions.requestOwnerServiceAction("MAINTENANCE", {}, form({ listingId: homeA, offerId: offer.fix, subject: "Fuite sous l'évier", description: "De l'eau sous l'évier de la cuisine." }));
    expect(res.error).toBeUndefined();
    const r = await db.residentRequest.findFirstOrThrow({ where: { listingId: homeA, kind: "MAINTENANCE" } });
    maintenanceId = r.id;
    requestIds.push(r.id);
    expect(r).toMatchObject({ status: "NEW", ownerUserId: ownerA.id, listingId: homeA, coproprieteId: null, lotId: null, coproOwnerId: null, billing: "DIRECT", requesterId: ownerA.id, saleTotalCents: null });
    expect(sent.some((n) => n.kind === "resident.staff_new" && n.text.includes(`Riad A ${TAG}`))).toBe(true);
    expect(sent.some((n) => n.kind === "resident.received" && n.to.email === ownerA.actor.user.email && n.text.includes(`/proprietaire/services/${r.id}`))).toBe(true);
    // Not for another owner's home, another organization's, with a photo too many or a description too short.
    expect((await ownerActions.requestOwnerServiceAction("MAINTENANCE", {}, form({ listingId: homeB, offerId: offer.fix, description: "Chez le voisin." }))).error).toBeTruthy();
    expect((await ownerActions.requestOwnerServiceAction("MAINTENANCE", {}, form({ listingId: homeX, offerId: offer.fix, description: "Ailleurs encore." }))).error).toBeTruthy();
    expect((await ownerActions.requestOwnerServiceAction("MAINTENANCE", {}, form({ listingId: homeA, offerId: offer.fix, description: "abc" }))).error).toBe("Décrivez le problème (5 à 4000 caractères).");
    await expect(inSigma(() => requests.createRequestAsOwner(ownerA.actor, ownerA.v, homeB, { kind: "MAINTENANCE", offerId: offer.fix, description: "Chez le voisin." }))).rejects.toMatchObject({ code: "INVALID_LOT" });
    // The portal's actions are the owners' only.
    as(coowner.headers);
    expect((await ownerActions.requestOwnerServiceAction("MAINTENANCE", {}, form({ listingId: homeA, offerId: offer.fix, description: "Un copropriétaire." }))).error).toBeTruthy();
    as(new Headers());
    expect((await ownerActions.requestOwnerServiceAction("MAINTENANCE", {}, form({ listingId: homeA, offerId: offer.fix, description: "Un anonyme." }))).error).toBeTruthy();
    expect(await db.residentRequest.count({ where: { listingId: { in: homes } } })).toBe(1);
  });

  it("the database keeps the place consistent: a lot or a home, the home's own owner", async () => {
    const base = { organizationId: sigma, kind: "MAINTENANCE" as const, title: "x", locale: "fr" };
    // Another owner's home, a non-owner, both places, no place, a deduction on a copropriétaire's request.
    await expect(inSigma(() => db.residentRequest.create({ data: { ...base, id: `rr${TAG}a`, listingId: homeB, ownerUserId: ownerA.id } }))).rejects.toThrow(/owns the home/);
    await expect(inSigma(() => db.residentRequest.create({ data: { ...base, id: `rr${TAG}b`, listingId: homeA, ownerUserId: admin.id } }))).rejects.toThrow(/owns the home/);
    await expect(inSigma(() => db.residentRequest.create({ data: { ...base, id: `rr${TAG}c` } }))).rejects.toThrow();
    await expect(inSigma(() => db.residentRequest.create({ data: { ...base, id: `rr${TAG}d`, listingId: homeA } }))).rejects.toThrow();
    await expect(runInOrganization(otherOrg, () => db.residentRequest.create({ data: { ...base, id: `rr${TAG}e`, listingId: homeA, ownerUserId: ownerA.id } }))).rejects.toThrow();
  });

  it("devis: the owner sees it without the cost and accepts; another owner can't see or answer it", async () => {
    as(admin.headers);
    expect((await staffActions.sendQuoteAction(maintenanceId, {}, form({ label: ["Déplacement", "Siphon et joints", ""], qty: ["1", "2", ""], unit: ["150", "100", ""], cost: ["100", "60", ""] }))).error).toBeUndefined();
    expect(await db.residentRequest.findUniqueOrThrow({ where: { id: maintenanceId } })).toMatchObject({ status: "QUOTED", saleTotalCents: 35_000, costTotalCents: 22_000, marginCents: 13_000 });
    const mine = await inSigma(() => views.scopeRequest(ownerScope(ownerA.v), maintenanceId));
    expect(mine).toMatchObject({ lot: `Riad A ${TAG}`, billing: "DIRECT", statement: null });
    expect(mine!.quotes[0]).toMatchObject({ totalCents: 35_000, answerable: true });
    expect(JSON.stringify(mine)).not.toMatch(/costUnitCents|costCents|marginCents|costTotalCents|internalNote/);
    expect((await inSigma(() => views.scopeRequests(ownerScope(ownerA.v)))).map((r) => r.id)).toEqual([maintenanceId]);
    // Another owner of the organization, an owner of another organization: nothing.
    expect(await inSigma(() => views.scopeRequests(ownerScope(ownerB.v)))).toEqual([]);
    expect(await inSigma(() => views.scopeRequest(ownerScope(ownerB.v), maintenanceId))).toBeNull();
    expect(await runInOrganization(otherOrg, () => views.scopeRequest(ownerScope(ownerX.v), maintenanceId))).toBeNull();
    const quoteId = mine!.quotes[0].id;
    await expect(inSigma(() => requests.acceptQuoteAsOwner(ownerB.actor, ownerB.v, maintenanceId, quoteId))).rejects.toMatchObject({ status: 404 });
    as(ownerB.headers);
    expect((await ownerActions.answerOwnerQuoteAction(maintenanceId, quoteId, true, {})).error).toBeTruthy();
    expect((await ownerActions.cancelOwnerServiceAction(maintenanceId, {})).error).toBeTruthy();
    as(ownerA.headers);
    expect(await ownerActions.answerOwnerQuoteAction(maintenanceId, quoteId, true, {})).toMatchObject({ message: expect.any(String) });
    expect(await db.residentRequest.findUniqueOrThrow({ where: { id: maintenanceId } })).toMatchObject({ status: "ACCEPTED" });
    expect(sent.some((n) => n.kind === "resident.staff_accepted")).toBe(true);
  });

  it("the associés see it among the residents' requests, as an owner's", async () => {
    const all = await inSigma(() => views.staffRequests(sigma, { owners: true }));
    expect(all.items.filter((r) => requestIds.includes(r.id)).map((r) => [r.copropriete, r.ownerRequest, r.billing, r.coproprieteId])).toEqual([[`Riad A ${TAG}`, true, "DIRECT", null]]);
    expect((await inSigma(() => views.staffRequests(sigma, { owners: false }))).items.some((r) => requestIds.includes(r.id))).toBe(false);
    const d = await inSigma(() => views.staffRequest(sigma, maintenanceId));
    expect(d).toMatchObject({ ownerRequest: true, resident: ownerA.actor.user.name, residentEmail: ownerA.actor.user.email, canChangeBilling: true, statement: null, address: `Derb ${TAG}, Marrakech` });
    expect(await runInOrganization(otherOrg, () => views.staffRequest(otherOrg, maintenanceId))).toBeNull();
  });
});

describe("billing an owner's service: deducted from the next statement (rebilled expense)", () => {
  let expenseId: string;

  it("an associé chooses per request; only an owner's request can be deducted", async () => {
    as(admin.headers);
    expect(await staffActions.billingAction(maintenanceId, {}, form({ billing: "OWNER_STATEMENT" }))).toMatchObject({ message: expect.any(String) });
    expect(await db.residentRequest.findUniqueOrThrow({ where: { id: maintenanceId } })).toMatchObject({ billing: "OWNER_STATEMENT", expenseId: null });
    expect((await inSigma(() => views.scopeRequest(ownerScope(ownerA.v), maintenanceId)))!.statement).toBe("TO_COME");
    expect((await staffActions.billingAction(maintenanceId, {}, form({ billing: "CASH" }))).error).toBeTruthy();
    expect(await db.auditLog.count({ where: { action: "resident.billing_set", targetId: maintenanceId } })).toBe(1);
    // Not the owner's choice, nor another organization's associé's.
    await expect(runInOrganization(otherOrg, () => requests.setBilling(otherAdmin.actor, maintenanceId, "DIRECT"))).rejects.toMatchObject({ status: 404 });
    as(ownerA.headers);
    expect((await staffActions.billingAction(maintenanceId, {}, form({ billing: "DIRECT" }))).error).toBeTruthy();
    expect((await db.residentRequest.findUniqueOrThrow({ where: { id: maintenanceId } })).billing).toBe("OWNER_STATEMENT");
    // A copropriétaire's request is never deducted from a statement (the database refuses it too).
    const seeded = await db.residentRequest.findFirst({ where: { organizationId: sigma, coproprieteId: { not: null } }, select: { id: true } });
    if (seeded) {
      await expect(inSigma(() => requests.setBilling(admin.actor, seeded.id, "OWNER_STATEMENT"))).rejects.toMatchObject({ code: expect.stringMatching(/NOT_OWNER_REQUEST|REQUEST_STATE|ALREADY_PAID/) });
      await expect(inSigma(() => db.residentRequest.update({ where: { id: seeded.id }, data: { billing: "OWNER_STATEMENT" } }))).rejects.toThrow();
    }
  });

  it("given to a partner, who sees the home's address and the owner's first name only, and does the job", async () => {
    const day = todayIso();
    await inSigma(() => requests.scheduleRequest(admin.actor, maintenanceId, { day, start: 1380, end: 1439, assigneeId: null, partnerId: partnerA }));
    const job = await inSigma(() => partnerJobs.partnerJob({ userId: pA.id, organizationId: sigma, partnerId: partnerA }, maintenanceId));
    expect(job).toMatchObject({ partnerTotalCents: 22_000, address: { residence: `Riad A ${TAG}`, street: `Derb ${TAG}`, city: "Marrakech", lot: "" }, residentFirstName: ownerA.actor.user.name.split(" ")[0] });
    expect(JSON.stringify(job)).not.toMatch(/35000|13000|@/);
    expect(await inSigma(() => partnerJobs.partnerJob({ userId: pB.id, organizationId: sigma, partnerId: partnerB }, maintenanceId))).toBeNull();
    const before = await db.financialEntry.count();
    await inSigma(() => partnerJobs.completeJob({ userId: pA.id, organizationId: sigma, partnerId: partnerA }, maintenanceId, "Siphon et joints changés.", [PNG]));
    const r = await db.residentRequest.findUniqueOrThrow({ where: { id: maintenanceId } });
    expect(r).toMatchObject({ status: "DONE", billing: "OWNER_STATEMENT", paidAt: null });
    expect(r.expenseId).toMatch(/^exp_/);
    expenseId = r.expenseId!;
    // The service's margin and cost: the organization's revenue, for no home and no owner…
    expect(await journalOf(maintenanceId)).toEqual([
      { kind: "RESIDENT_SERVICE", account: "SERVICE_MARGIN", amountCents: 13_000, ownerId: null, listingId: null },
      { kind: "RESIDENT_SERVICE", account: "SERVICE_PARTNER_COST", amountCents: 22_000, ownerId: null, listingId: null },
    ]);
    // …and the sale price deducted from the owner: one rebilled expense of the home, validated (no threshold).
    expect(await db.expense.findUniqueOrThrow({ where: { id: expenseId } })).toMatchObject({ listingId: homeA, ownerId: ownerA.id, amountCents: 35_000, paidBy: "SIGMA", rebillToOwner: true, status: "VALIDATED", approvalStatus: "NOT_REQUIRED", category: "REPAIR", createdById: pA.id });
    expect(await expenseEntries(expenseId)).toEqual([{ kind: "EXPENSE", account: "EXPENSE_REBILLED", amountCents: 35_000, ownerId: ownerA.id, listingId: homeA }]);
    expect(await db.financialEntry.count()).toBe(before + 3);
    expect(sent.some((n) => n.kind === "expense_approval")).toBe(false);
    // The owner got the report by e-mail (PDF attached).
    const done = sent.find((n) => n.kind === "resident.done" && n.to.email === ownerA.actor.user.email)!;
    expect(done.attachments?.[0].contentType).toBe("application/pdf");
    expect(pdfText(done.attachments![0].bytes)).toContain(`Propriétaire : ${ownerA.actor.user.name}`);
  });

  it("the owner's statement of the month carries the rebilled line and a net due reduced by exactly its amount", async () => {
    const s = await inSigma(() => statements.buildStatement(sigma, ownerA.id, MONTH));
    const section = s!.data.listings.find((l) => l.listingId === homeA)!;
    expect(section.expenses).toHaveLength(1);
    expect(section.expenses[0]).toMatchObject({ expenseId, effect: "REBILLED", amountCents: 35_000, netEffectCents: -35_000, reversal: false });
    expect(section.expenses[0].description).toContain("Fuite sous l'évier");
    expect(section.totals).toMatchObject({ expensesNetCents: -35_000, netDueCents: -35_000, grossCents: 0 });
    expect(s!.data.summary).toMatchObject({ expensesNetCents: -35_000, netDueCents: -35_000 });
    // Another owner's statement has nothing of it.
    const other = await inSigma(() => statements.buildStatement(sigma, ownerB.id, MONTH));
    expect(other?.data.listings.flatMap((l) => l.expenses) ?? []).toEqual([]);
    // What the owner and the associés see.
    expect((await inSigma(() => views.scopeRequest(ownerScope(ownerA.v), maintenanceId)))!.statement).toBe("DEDUCTED");
    expect(await inSigma(() => views.staffRequest(sigma, maintenanceId))).toMatchObject({ statement: "DEDUCTED", canChangeBilling: false, expenseId });
  });

  it("once deducted: no direct payment, no change of mind without reversing the expense", async () => {
    await expect(inSigma(() => requests.recordPayment(admin.actor, maintenanceId, "CASH"))).rejects.toMatchObject({ code: "ON_STATEMENT" });
    await expect(inSigma(() => requests.setBilling(admin.actor, maintenanceId, "DIRECT"))).rejects.toMatchObject({ code: "ON_STATEMENT" });
    // Reversed in Finances (a mistake): the statement is back to zero, and the choice is open again.
    await inSigma(() => expenses.reverseExpense(admin.actor, expenseId, "Geste commercial"));
    const s = await inSigma(() => statements.buildStatement(sigma, ownerA.id, MONTH));
    expect(s!.data.summary.netDueCents).toBe(0);
    expect((await inSigma(() => views.staffRequest(sigma, maintenanceId)))).toMatchObject({ statement: "REVERSED", canChangeBilling: true });
    await inSigma(() => requests.setBilling(admin.actor, maintenanceId, "DIRECT"));
    expect(await db.residentRequest.findUniqueOrThrow({ where: { id: maintenanceId } })).toMatchObject({ billing: "DIRECT", expenseId: null });
    // Paid directly then.
    await inSigma(() => requests.recordPayment(admin.actor, maintenanceId, "BANK_TRANSFER"));
    expect((await db.residentRequest.findUniqueOrThrow({ where: { id: maintenanceId } })).paidAt).not.toBeNull();
    await expect(inSigma(() => requests.setBilling(admin.actor, maintenanceId, "OWNER_STATEMENT"))).rejects.toMatchObject({ code: "ALREADY_PAID" });
    // The service's own entries never moved.
    expect((await journalOf(maintenanceId)).map((e) => e.amountCents)).toEqual([13_000, 22_000]);
  });

  it("above the owner's approval threshold the deduction waits for their agreement (existing mechanics)", async () => {
    await db.ownerSettings.create({ data: { organizationId: sigma, ownerId: ownerA.id, expenseApprovalThresholdCents: 10_000 } });
    // Gas: 3 bottles × 60 MAD = 180 MAD, scheduled at once with its task; deducted from the statement.
    as(ownerA.headers);
    const day = todayIso();
    expect((await ownerActions.requestOwnerServiceAction("GAS", {}, form({ listingId: homeA, offerId: offer.gas, quantity: "3", day, slot: "0", lead: "0" }))).error).toBeUndefined();
    const r = await db.residentRequest.findFirstOrThrow({ where: { listingId: homeA, kind: "GAS" }, include: { task: { include: { items: true } } } });
    gasId = r.id;
    requestIds.push(r.id);
    expect(r).toMatchObject({ status: "SCHEDULED", saleTotalCents: 18_000, costTotalCents: 13_500, marginCents: 4_500, ownerUserId: ownerA.id });
    // The agent's task is at the home (its title and address), with the owner as the person to meet.
    const task = r.task!;
    await inSigma(async () => {
      await requests.setBilling(admin.actor, gasId, "OWNER_STATEMENT");
      await tasks.assignTask(admin.actor, task.id, agent.id);
      const seen = await tasks.getTask(agent.actor, task.id);
      expect(seen).toMatchObject({ listingId: null, listingTitle: `Riad A ${TAG}`, address: `Derb ${TAG}`, resident: { requestId: gasId, kind: "GAS", name: ownerA.actor.user.name } });
      await tasks.startTask(agent.actor, task.id);
      for (const i of task.items) {
        await tasks.setItemChecked(agent.actor, task.id, i.id, true);
        if (i.requiresPhoto) await tasks.addTaskPhoto(agent.actor, task.id, i.id, PNG);
      }
      await tasks.completeTask(agent.actor, task.id);
    });
    const done = await db.residentRequest.findUniqueOrThrow({ where: { id: gasId } });
    expect(done.status).toBe("DONE");
    const e = await db.expense.findUniqueOrThrow({ where: { id: done.expenseId! } });
    // 180 MAD > 100 MAD: a draft waiting for the owner; nothing posted for it, nothing on the statement yet.
    expect(e).toMatchObject({ status: "DRAFT", approvalStatus: "PENDING", amountCents: 18_000, category: "SUPPLIES", rebillToOwner: true });
    expect(await expenseEntries(e.id)).toEqual([]);
    expect((await journalOf(gasId)).map((x) => [x.account, x.amountCents])).toEqual([["SERVICE_MARGIN", 4_500], ["SERVICE_PARTNER_COST", 13_500]]);
    expect((await inSigma(() => statements.buildStatement(sigma, ownerA.id, MONTH)))!.data.summary.netDueCents).toBe(0);
    expect(sent.filter((n) => n.kind === "expense_approval" && n.to.email === ownerA.actor.user.email)).toHaveLength(1);
    expect((await inSigma(() => views.scopeRequest(ownerScope(ownerA.v), gasId)))!.statement).toBe("PENDING_APPROVAL");
    expect((await inSigma(() => pendingApprovals(sigma, ownerA.id))).map((p) => p.id)).toEqual([e.id]);
    // Another owner can't decide; the owner approves: validated, on the statement.
    await expect(inSigma(() => decideExpenseApproval(ownerB.actor, e.id, true))).rejects.toMatchObject({ status: 404 });
    await inSigma(() => decideExpenseApproval(ownerA.actor, e.id, true));
    expect(await db.expense.findUniqueOrThrow({ where: { id: e.id } })).toMatchObject({ status: "VALIDATED", approvalStatus: "APPROVED" });
    expect(await expenseEntries(e.id)).toEqual([{ kind: "EXPENSE", account: "EXPENSE_REBILLED", amountCents: 18_000, ownerId: ownerA.id, listingId: homeA }]);
    const s = await inSigma(() => statements.buildStatement(sigma, ownerA.id, MONTH));
    expect(s!.data.summary).toMatchObject({ expensesNetCents: -18_000, netDueCents: -18_000 });
    expect(s!.data.listings.find((l) => l.listingId === homeA)!.expenses.filter((x) => !x.reversal && x.expenseId === e.id)).toHaveLength(1);
    expect((await inSigma(() => views.scopeRequest(ownerScope(ownerA.v), gasId)))!.statement).toBe("DEDUCTED");
  });

  it("refused by the owner: nothing deducted; the associé switches back to a direct payment (the draft is removed)", async () => {
    as(ownerA.headers);
    const day = todayIso();
    expect((await ownerActions.requestOwnerServiceAction("CLEANING", {}, form({ listingId: homeA, offerId: offer.clean, day, slot: "0", lead: "0" }))).error).toBeUndefined();
    const r = await db.residentRequest.findFirstOrThrow({ where: { listingId: homeA, kind: "CLEANING" } });
    directId = r.id;
    requestIds.push(r.id);
    // Chosen once the job is done: the expense is created at that moment.
    await inSigma(async () => {
      await requests.scheduleRequest(admin.actor, directId, { day, start: 1380, end: 1439, assigneeId: null, partnerId: partnerA });
      await requests.completeAsStaff(admin.actor, directId, "Ménage fait.", []);
    });
    expect(await db.residentRequest.findUniqueOrThrow({ where: { id: directId } })).toMatchObject({ status: "DONE", billing: "DIRECT", expenseId: null });
    await inSigma(() => requests.setBilling(admin.actor, directId, "OWNER_STATEMENT"));
    const pending = await db.residentRequest.findUniqueOrThrow({ where: { id: directId } });
    const e = await db.expense.findUniqueOrThrow({ where: { id: pending.expenseId! } });
    expect(e).toMatchObject({ status: "DRAFT", approvalStatus: "PENDING", amountCents: 20_000, category: "CLEANING" });
    await inSigma(() => decideExpenseApproval(ownerA.actor, e.id, false, "Je préfère payer directement"));
    expect(await inSigma(() => views.staffRequest(sigma, directId))).toMatchObject({ statement: "REFUSED", canChangeBilling: true });
    expect((await inSigma(() => views.scopeRequest(ownerScope(ownerA.v), directId)))!.statement).toBe("REFUSED");
    await inSigma(() => requests.setBilling(admin.actor, directId, "DIRECT"));
    expect(await db.expense.findUnique({ where: { id: e.id } })).toBeNull();
    expect(await db.residentRequest.findUniqueOrThrow({ where: { id: directId } })).toMatchObject({ billing: "DIRECT", expenseId: null });
    // The statement only holds what the owner agreed to.
    expect((await inSigma(() => statements.buildStatement(sigma, ownerA.id, MONTH)))!.data.summary.netDueCents).toBe(-18_000);
  });

  it("the owner's report and photos: theirs only", async () => {
    const ok = await reportRoute(new Request("http://localhost:3100/x", { headers: ownerA.headers }), { params: Promise.resolve({ requestId: maintenanceId }) });
    expect(ok.status).toBe(200);
    expect(pdfText(new Uint8Array(await ok.arrayBuffer()))).toContain("Rapport d'intervention");
    for (const h of [ownerB.headers, coowner.headers, pA.headers, new Headers()]) {
      expect((await reportRoute(new Request("http://localhost:3100/x", { headers: h }), { params: Promise.resolve({ requestId: maintenanceId }) })).status).toBe(404);
    }
    const detail = await inSigma(() => views.scopeRequest(ownerScope(ownerA.v), maintenanceId));
    expect(detail!.workPhotos).toHaveLength(1);
    const photo = (h: Headers) => photoRoute(new Request("http://localhost:3100/x", { headers: h }), { params: Promise.resolve({ requestId: maintenanceId, photoId: detail!.workPhotos[0] }) });
    expect((await photo(ownerA.headers)).status).toBe(200);
    expect((await photo(ownerB.headers)).status).toBe(404);
    expect((await photo(ownerX.headers)).status).toBe(404);
  });

  it("the database alone (RLS): another organization sees none of these requests", async () => {
    expect(await runInOrganization(otherOrg, () => db.residentRequest.count({ where: { id: { in: requestIds } } }))).toBe(0);
    expect(await runInOrganization(otherOrg, () => db.expense.count({ where: { listingId: homeA } }))).toBe(0);
  });
});

describe("partner statements include the jobs done for residents and owners", () => {
  it("the month's lines, total and amount due; marked paid with the month", async () => {
    const v = { organizationId: sigma, partnerId: partnerA };
    const s = (await inSigma(() => portal.partnerStatement(v, MONTH)))!;
    // The plumbing job (devis cost 220 MAD) and the cleaning (catalogue cost 80 MAD), both done by partner A.
    expect(s.lines.map((l) => [l.id, l.source, l.partnerTotalCents, l.paid]).sort()).toEqual([[directId, "RESIDENT", 8_000, false], [maintenanceId, "RESIDENT", 22_000, false]].sort());
    expect(s).toMatchObject({ count: 2, totalCents: 30_000, paidCents: 0, dueCents: 30_000 });
    // Never the sale price or the margin.
    expect(JSON.stringify(s)).not.toMatch(/35000|20000|13000|12000/);
    const lists = await inSigma(() => portal.partnerRequests({ userId: pA.id, organizationId: sigma, partnerId: partnerA }));
    expect(lists.dueCents).toBe(30_000);
    expect((await inSigma(() => portal.partnerMonths(v))).find((m) => m.month === MONTH)).toMatchObject({ count: 2, totalCents: 30_000, dueCents: 30_000 });
    // Another partner has nothing of them; the gas delivery was done by the team (no partner): in no statement.
    expect((await inSigma(() => portal.partnerStatement({ organizationId: sigma, partnerId: partnerB }, MONTH)))!.count).toBe(0);
    expect(s.lines.some((l) => l.id === gasId)).toBe(false);
    // The PDF, in the partner's portal language.
    const pdf = await statementPdfRoute(new Request("http://localhost:3100/x", { headers: pA.headers }), { params: Promise.resolve({ mois: MONTH }) });
    expect(pdf.status).toBe(200);
    const text = pdfText(new Uint8Array(await pdf.arrayBuffer()));
    expect(text).toContain("Fuite sous l'évier (intervention chez un résident)");
    expect(text).toContain("300,00 MAD");
    // The associés mark the month paid: both jobs, journaled; the due falls to zero.
    const paid = await inSigma(() => partnerAdmin.markPartnerMonthPaid(admin.actor, partnerA, MONTH));
    expect(paid).toEqual({ count: 2, totalCents: 30_000 });
    expect(await inSigma(() => partnerAdmin.markPartnerMonthPaid(admin.actor, partnerA, MONTH))).toEqual({ count: 0, totalCents: 0 });
    expect((await inSigma(() => portal.partnerStatement(v, MONTH)))!).toMatchObject({ paidCents: 30_000, dueCents: 0 });
    expect(await db.auditLog.count({ where: { action: "resident.partner_paid", targetId: { in: [maintenanceId, directId] } } })).toBe(2);
    expect((await db.residentRequest.findUniqueOrThrow({ where: { id: maintenanceId } })).partnerPaidById).toBe(admin.id);
    expect((await inSigma(() => views.staffRequest(sigma, maintenanceId)))!.partnerPaidAt).not.toBeNull();
    // Another organization's associé can't mark anything.
    await expect(runInOrganization(otherOrg, () => partnerAdmin.markPartnerMonthPaid(otherAdmin.actor, partnerA, MONTH))).rejects.toMatchObject({ status: 404 });
  });

  it("the partner's e-mail of a job follows the account's portal language", async () => {
    await db.user.update({ where: { id: pB.id }, data: { portalLocale: "es" } });
    as(ownerB.headers);
    const day = todayIso();
    expect((await ownerActions.requestOwnerServiceAction("CLEANING", {}, form({ listingId: homeB, offerId: offer.clean, day: addDays(day, 1), slot: "0", lead: "0" }))).error).toBeUndefined();
    const r = await db.residentRequest.findFirstOrThrow({ where: { listingId: homeB } });
    requestIds.push(r.id);
    const before = sent.length;
    await inSigma(() => requests.scheduleRequest(admin.actor, r.id, { day: addDays(day, 1), start: 600, end: 720, assigneeId: null, partnerId: partnerB }));
    const mail = sent.slice(before).find((n) => n.kind === "resident.partner_job")!;
    expect(mail.to.email).toBe(pB.actor.user.email);
    expect(mail.subject).toContain("intervención");
    expect(mail.text).toContain("le confía una intervención en casa de un residente");
    expect(mail.text).toContain("10:00");
    // The owner may cancel while it is not done (notice 0 h here).
    as(ownerB.headers);
    expect(await ownerActions.cancelOwnerServiceAction(r.id, {})).toMatchObject({ message: expect.any(String) });
    expect((await db.residentRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("CANCELLED");
  });
});

describe("promo code and commission base (organization parameter)", () => {
  it("default: after the discount; « before » adds the discount back to the base when the terms are re-applied", async () => {
    expect((await inSigma(() => getFinanceSettings(sigma))).promoBase).toBe("AFTER_DISCOUNT");
    const guest = await db.user.create({ data: { name: `Voyageur ${TAG}`, email: `guest-${TAG.toLowerCase()}@test.sigma.test` } });
    createdUsers.push(guest.id);
    // 3 nights × 1000 MAD − 300 MAD of promo + 200 MAD of cleaning = 2 900 MAD.
    const b = await db.booking.create({ data: { organizationId: sigma, listingId: homeA, guestId: guest.id, source: "DIRECT", status: "CONFIRMED", checkIn: new Date("2031-03-10T00:00:00Z"), checkOut: new Date("2031-03-13T00:00:00Z"), adults: 2, nightlyCents: 100_000, serviceFeeCents: 0, totalCents: 290_000, cleaningFeeCents: 20_000, discountCents: 30_000 } });
    await inSigma(() => syncBookingFinance(db, b.id, { actorId: admin.id }));
    expect(await db.bookingFinance.findUniqueOrThrow({ where: { bookingId: b.id } })).toMatchObject({ promoBase: "AFTER_DISCOUNT", grossCents: 290_000, commissionBaseCents: 270_000, commissionCents: 54_000, ownerShareCents: 216_000 });
    const s = await inSigma(() => getFinanceSettings(sigma));
    await inSigma(() => saveFinanceSettings(admin.actor, { cleaningBeneficiary: s.cleaningBeneficiary, commissionBase: s.commissionBase, promoBase: "BEFORE_DISCOUNT", allocation: s.allocation, platformFeeBps: s.platformFeeBps }));
    // Existing splits keep their terms until « Réappliquer les conditions du bien ».
    await inSigma(() => syncBookingFinance(db, b.id, { actorId: admin.id }));
    expect((await db.bookingFinance.findUniqueOrThrow({ where: { bookingId: b.id } })).commissionCents).toBe(54_000);
    await inSigma(() => syncBookingFinance(db, b.id, { actorId: admin.id, reapplyTerms: true }));
    expect(await db.bookingFinance.findUniqueOrThrow({ where: { bookingId: b.id } })).toMatchObject({ promoBase: "BEFORE_DISCOUNT", grossCents: 290_000, commissionBaseCents: 300_000, commissionCents: 60_000, ownerShareCents: 210_000 });
    // The journal follows by difference: the month's commission and owner share add up to the new split.
    const entries = await db.financialEntry.findMany({ where: { bookingId: b.id }, select: { account: true, amountCents: true } });
    const total = (account: string) => entries.filter((e) => e.account === account).reduce((t, e) => t + e.amountCents, 0);
    expect([total("COMMISSION"), total("OWNER_SHARE"), total("CLEANING_SIGMA")]).toEqual([60_000, 210_000, 20_000]);
    await inSigma(() => saveFinanceSettings(admin.actor, { cleaningBeneficiary: s.cleaningBeneficiary, commissionBase: s.commissionBase, promoBase: "AFTER_DISCOUNT", allocation: s.allocation, platformFeeBps: s.platformFeeBps }));
  });
});
