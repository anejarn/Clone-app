import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/generated/prisma/enums";

/**
 * Lot 11, quality and trust, through the real server actions, routes and functions: mandates (two types, commission
 * from the organization's parameters, termination by the owner without fees, made effective by the worker), the
 * owner's approval of expenses above their threshold, inspections with reference photos and the random spot-check,
 * stocks and their restock task, preventive maintenance (worker job), the quality score and its alert, the compliance
 * certificate (PDF), the document vault, the statements of a non-resident owner / « au nom du propriétaire » — and,
 * for each, the refusals by role and the isolation between organizations (« introuvable »).
 *
 * Everything happens in two organizations this file creates (TAG); their rows are removed at the end (validated
 * expenses with sigma.ledger_reset, like the finances tests; the journal's entries stay in this file's organization).
 */
const ctx = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => ctx.headers,
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), updateTag: vi.fn(), refresh: vi.fn() }));

const quality = await import("@/app/admin/qualite/actions");
const insp = await import("@/app/admin/inspections/actions");
const stocks = await import("@/app/admin/stocks/actions");
const owner = await import("@/app/proprietaire/actions");
const fin = await import("@/app/admin/finances/actions");
const { GET: certificateRoute } = await import("@/app/api/compliance-certificates/[id]/route");
const { GET: media } = await import("@/app/media/[...key]/route");
const inspections = await import("@/lib/server/quality/inspections");
const { finalizeTerminations } = await import("@/lib/server/quality/mandates");
const { runPreventiveMaintenance } = await import("@/lib/server/quality/maintenance");
const { runQualityScores, homeQuality } = await import("@/lib/server/quality/score");
const { homeCompliance } = await import("@/lib/server/quality/compliance");
const { buildStatement } = await import("@/lib/server/finance/statements");
const { syncBookingFinance } = await import("@/lib/finance/post");
const { decryptSecret } = await import("@/lib/secrets/access-codes");
const { db } = await import("@/lib/server/db");
const { LocalStorage } = await import("@/lib/storage/local");
const { setFileStorage } = await import("@/lib/storage");
const { todayInTimeZone } = await import("@/lib/dates");
const { signedInMember } = await import("./staff");
const { pdfTexts } = await import("../support/pdf-text");

type Authorized = import("@/lib/server/authz").Authorized;

const TAG = `Q${Date.now()}`;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const PDF = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n");
const DAY = 86_400_000;
const today = todayInTimeZone("Africa/Casablanca");
const iso = (d: Date) => d.toISOString().slice(0, 10);
const plus = (n: number) => new Date(today.getTime() + n * DAY);

interface Member {
  headers: Headers;
  actor: Authorized;
  id: string;
}

let storeDir: string;
let org: string;
let otherOrg: string;
let admin: Member;
let agent: Member;
let agentB: Member;
let ownerA: Member;
let ownerB: Member;
let otherAdmin: Member;
let otherOwner: Member;
let home: string;
let homeB: string;
let otherHome: string;
const refusedStaff = new Map<string, Headers>();

const as = (h: Headers) => {
  ctx.headers = h;
};
function form(values: Record<string, string> = {}, files: Record<string, Buffer> = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.append(k, v);
  for (const [k, v] of Object.entries(files)) f.append(k, new File([new Uint8Array(v)], `${k}.bin`));
  return f;
}
const DENIED = /Connectez-vous|Accès refusé|double authentification/;

async function member(role: Role, organizationId: string | null, twoFactor = true): Promise<Member> {
  const m = await signedInMember({ role, organizationId, twoFactor, name: `${role} ${TAG}` });
  const actor: Authorized = { user: { id: m.user.id, name: m.user.name, email: m.user.email, role, twoFactorEnabled: twoFactor }, organizationId: organizationId ?? "" };
  return { headers: m.headers, actor, id: m.user.id };
}

async function makeHome(organizationId: string, ownerId: string) {
  const place = await db.place.findFirstOrThrow({ where: { slug: "medina" } });
  const l = await db.listing.create({
    data: { title: `Riad qualité ${TAG} ${Math.random().toString(36).slice(2, 6)}`, description: "x", organizationId, placeId: place.id, ownerId, address: `Derb ${TAG}`, lat: 31.63, lng: -7.99, maxGuests: 4, minNights: 1, priceCents: 90_000, cleaningFeeCents: 20_000, commissionBps: 2000 },
  });
  return l.id;
}

const mediaGet = (url: string, headers: Headers) => media(new Request(`http://localhost:3100${url}`, { headers }), { params: Promise.resolve({ key: url.replace(/^\/media\//, "").split("/") }) });
const cert = (id: string, headers: Headers) => certificateRoute(new Request(`http://localhost:3100/api/compliance-certificates/${id}`, { headers }), { params: Promise.resolve({ id }) });

beforeAll(async () => {
  storeDir = await mkdtemp(join(tmpdir(), "sigma-quality-"));
  setFileStorage(new LocalStorage(storeDir));
  org = (await db.organization.create({ data: { name: `Qualité ${TAG}`, slug: `q-${TAG.toLowerCase()}` } })).id;
  otherOrg = (await db.organization.create({ data: { name: `Autre ${TAG}`, slug: `q-other-${TAG.toLowerCase()}` } })).id;
  admin = await member("ADMIN", org);
  agent = await member("AGENT", org);
  agentB = await member("AGENT", org);
  ownerA = await member("OWNER", org, false);
  ownerB = await member("OWNER", org, false);
  otherAdmin = await member("ADMIN", otherOrg);
  otherOwner = await member("OWNER", otherOrg, false);
  home = await makeHome(org, ownerA.id);
  homeB = await makeHome(org, ownerB.id);
  otherHome = await makeHome(otherOrg, otherOwner.id);
  refusedStaff.set("anonymous", new Headers());
  refusedStaff.set("guest", (await member("GUEST", null, false)).headers);
  refusedStaff.set("owner", ownerA.headers);
  refusedStaff.set("admin without 2FA", (await member("ADMIN", org, false)).headers);
});

beforeEach(() => as(admin.headers));

afterAll(async () => {
  const orgs = [org, otherOrg];
  await db.$transaction([
    db.$queryRaw`SELECT set_config('sigma.ledger_reset', 'on', true)`,
    db.qualityScore.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.inspection.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.inspectionRoom.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.stockItem.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.maintenancePlan.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.managementMandate.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.ownerSettings.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.ownerDocument.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.expense.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.task.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.booking.deleteMany({ where: { organizationId: { in: orgs } } }),
    db.listing.deleteMany({ where: { organizationId: { in: orgs } } }),
  ]);
  setFileStorage(undefined);
  await rm(storeDir, { recursive: true, force: true });
});

describe("who may do what", () => {
  it("refuses every Qualité action to anonymous visitors, guests, owners, agents and an associé without 2FA", async () => {
    const refused = new Map([...refusedStaff, ["agent", agent.headers]]);
    for (const [who, headers] of refused) {
      as(headers);
      const results = [
        await quality.saveQualitySettingsAction({}, form({ fullCommission: "1", remoteCommission: "1", noticeDays: "0", alertBelow: "0", dropPoints: "1" })),
        await quality.saveMandateAction(home, {}, form({ type: "FULL_MANAGEMENT" })),
        await quality.cancelTerminationAction("m_x", {}),
        await quality.addRoomAction(home, {}, form({ name: "Pirate" })),
        await quality.updateRoomAction("r_x", {}, form({ name: "x" })),
        await quality.deleteRoomAction("r_x", {}),
        await quality.addPlanAction(home, {}, form({ equipment: "POOL", label: "Pirate", intervalDays: "10", nextDueOn: iso(plus(5)) })),
        await quality.updatePlanAction("p_x", {}, form({})),
        await quality.deletePlanAction("p_x", {}),
        await quality.addStockItemAction(home, {}, form({ name: "Pirate" })),
        await quality.deleteStockItemAction("s_x", {}),
        await quality.drawSpotCheckAction(),
        await quality.computeScoresAction({}),
      ];
      for (const r of results) expect(r, who).toEqual({ error: expect.stringMatching(DENIED) });
    }
    expect(await db.inspectionRoom.count({ where: { organizationId: org } })).toBe(0);
    expect(await db.managementMandate.count({ where: { organizationId: org } })).toBe(0);
  });

  it("refuses inspections and stock counts to anonymous visitors, guests, owners and staff without 2FA (agents may)", async () => {
    for (const [who, headers] of refusedStaff) {
      as(headers);
      for (const r of [await insp.startInspectionAction({}, form({ listingId: home })), await insp.recordCheckAction("i_x", "r_x", {}, form()), await insp.completeInspectionAction("i_x", {}, form()), await stocks.countStockAction("s_x", {}, form({ quantity: "1" }))]) {
        expect(r, who).toEqual({ error: expect.stringMatching(DENIED) });
      }
    }
  });

  it("refuses the owner portal's actions to anyone but an owner", async () => {
    for (const [who, headers] of [["anonymous", new Headers()], ["admin", admin.headers], ["agent", agent.headers]] as const) {
      as(headers);
      for (const r of [
        await owner.terminateMandateAction("m_x", {}, form({ confirm: "RÉSILIER" })),
        await owner.decideExpenseAction("e_x", true, {}, form()),
        await owner.saveOwnerSettingsAction({}, form({ threshold: "1" })),
        await owner.addVaultDocumentAction({}, form({ kind: "INSURANCE", title: "Pirate" }, { file: PDF })),
      ]) {
        expect(r, who).toEqual({ error: expect.stringMatching(DENIED) });
      }
    }
    expect(await db.ownerSettings.count({ where: { organizationId: org } })).toBe(0);
  });
});

describe("mandates", () => {
  it("full management takes the organization's default, remote management its own and gives the owner the cleaning fees", async () => {
    await db.organization.update({ where: { id: org }, data: { defaultCommissionBps: 2200, remoteCommissionBps: 1400, mandateNoticeDays: 30 } });
    expect(await quality.saveMandateAction(home, {}, form({ type: "FULL_MANAGEMENT" }))).toMatchObject({ message: expect.any(String) });
    let l = await db.listing.findUniqueOrThrow({ where: { id: home }, select: { commissionBps: true, cleaningFeeBeneficiary: true } });
    expect(l).toEqual({ commissionBps: 2200, cleaningFeeBeneficiary: null });
    expect(await quality.saveMandateAction(home, {}, form({ type: "REMOTE_MANAGEMENT", ownerNameListing: "on" }))).toMatchObject({ message: expect.any(String) });
    l = await db.listing.findUniqueOrThrow({ where: { id: home }, select: { commissionBps: true, cleaningFeeBeneficiary: true } });
    expect(l).toEqual({ commissionBps: 1400, cleaningFeeBeneficiary: "OWNER" });
    // A typed commission wins; still one open mandate.
    await quality.saveMandateAction(home, {}, form({ type: "REMOTE_MANAGEMENT", commission: "15", ownerNameListing: "on" }));
    expect((await db.listing.findUniqueOrThrow({ where: { id: home } })).commissionBps).toBe(1500);
    expect(await db.managementMandate.count({ where: { listingId: home } })).toBe(1);
    expect(await db.auditLog.count({ where: { organizationId: org, action: { in: ["mandate.created", "mandate.updated"] } } })).toBe(3);
    // Settings through the action.
    expect(await quality.saveQualitySettingsAction({}, form({ fullCommission: "20", remoteCommission: "15", noticeDays: "30", alertBelow: "70", dropPoints: "10" }))).toMatchObject({ message: "Paramètres enregistrés." });
    expect(await db.organization.findUniqueOrThrow({ where: { id: org }, select: { defaultCommissionBps: true, remoteCommissionBps: true } })).toEqual({ defaultCommissionBps: 2000, remoteCommissionBps: 1500 });
  });

  it("another organization finds nothing; the owner terminates without fees after confirmation, the worker ends it", async () => {
    as(otherAdmin.headers);
    expect(await quality.saveMandateAction(home, {}, form({ type: "FULL_MANAGEMENT" }))).toEqual({ error: "Bien introuvable." });
    const m = await db.managementMandate.findFirstOrThrow({ where: { listingId: home } });
    expect(await quality.cancelTerminationAction(m.id, {})).toEqual({ error: "Mandat introuvable." });
    for (const h of [otherOwner.headers, ownerB.headers]) {
      as(h);
      expect(await owner.terminateMandateAction(m.id, {}, form({ confirm: "RÉSILIER" }))).toEqual({ error: "Mandat introuvable." });
    }
    as(ownerA.headers);
    expect(await owner.terminateMandateAction(m.id, {}, form({ confirm: "oui" }))).toEqual({ error: "Pour confirmer, tapez RÉSILIER." });
    const r = await owner.terminateMandateAction(m.id, {}, form({ confirm: "résilier", reason: "Je reprends le bien" }));
    expect(r.message).toContain(iso(plus(30)).split("-").reverse().join("/"));
    const after = await db.managementMandate.findUniqueOrThrow({ where: { id: m.id } });
    expect(after).toMatchObject({ status: "TERMINATION_REQUESTED", ownerKeepsListing: true, terminationReason: "Je reprends le bien" });
    expect(iso(after.terminationEffectiveOn!)).toBe(iso(plus(30)));
    expect(await owner.terminateMandateAction(m.id, {}, form({ confirm: "RÉSILIER" }))).toEqual({ error: "Ce mandat est déjà résilié." });
    const audit = await db.auditLog.findFirstOrThrow({ where: { organizationId: org, action: "mandate.termination_requested", targetId: m.id } });
    expect(audit.details).toMatchObject({ feesCents: 0, ownerKeepsListing: true, noticeDays: 30 });
    // Not before its day; then terminated and the home off the site.
    expect((await finalizeTerminations(plus(29))).terminated).toBe(0);
    expect((await finalizeTerminations(plus(30))).terminated).toBeGreaterThanOrEqual(1);
    expect((await db.managementMandate.findUniqueOrThrow({ where: { id: m.id } })).status).toBe("TERMINATED");
    expect((await db.listing.findUniqueOrThrow({ where: { id: home } })).status).toBe("DRAFT");
    await db.listing.update({ where: { id: home }, data: { status: "PUBLISHED" } });
  });
});

describe("owner approval of expenses", () => {
  it("above the owner's threshold the expense waits, is refused, asked again after a change, then approved and posted", async () => {
    as(ownerB.headers);
    expect(await owner.saveOwnerSettingsAction({}, form({ threshold: "1000", residency: "NON_RESIDENT", country: "fr", holder: "Owner B", bank: "Banque", bankAccount: "FR76 3000 6000 0112 3456 7890 189", swift: "BNPAFRPP" }))).toMatchObject({ message: "Réglages enregistrés." });
    const s = await db.ownerSettings.findFirstOrThrow({ where: { ownerId: ownerB.id } });
    expect(s).toMatchObject({ expenseApprovalThresholdCents: 100_000, residenceCountry: "FR", bankAccountLast4: "0189" });
    expect(s.bankAccountEnc).not.toContain("3000");
    expect(decryptSecret(s.bankAccountEnc!, { organizationId: org, purpose: "owner-bank-account", scope: ownerB.id })).toBe("FR7630006000011234567890189");
    expect(JSON.stringify((await db.auditLog.findFirstOrThrow({ where: { action: "owner_settings.updated", organizationId: org } })).details)).not.toContain("3000");

    as(admin.headers);
    const small = await fin.createExpenseAction({}, form({ listingId: homeB, date: iso(plus(-1)), category: "REPAIR", description: "Joint", amount: "200", paidBy: "SIGMA", rebillToOwner: "on" }));
    expect((await fin.validateExpenseAction(small.id!)).message).toContain("passée au journal");
    const big = await fin.createExpenseAction({}, form({ listingId: homeB, date: iso(plus(-1)), category: "REPAIR", description: "Chauffe-eau", amount: "1500", paidBy: "SIGMA", rebillToOwner: "on" }));
    const id = big.id!;
    expect((await fin.validateExpenseAction(id)).message).toContain("attend sa validation");
    expect(await db.expense.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "DRAFT", approvalStatus: "PENDING" });
    expect(await db.financialEntry.count({ where: { expenseId: id } })).toBe(0);
    expect(await fin.validateExpenseAction(id)).toEqual({ error: "Cette dépense attend la validation du propriétaire." });

    // Nobody else decides.
    for (const h of [ownerA.headers, otherOwner.headers]) {
      as(h);
      expect(await owner.decideExpenseAction(id, true, {}, form())).toEqual({ error: "Dépense introuvable." });
    }
    as(ownerB.headers);
    expect(await owner.decideExpenseAction(id, false, {}, form({ note: "Trop cher" }))).toMatchObject({ message: "Dépense refusée." });
    expect(await db.expense.findUniqueOrThrow({ where: { id } })).toMatchObject({ approvalStatus: "REFUSED", approvalNote: "Trop cher", approvalDecidedById: ownerB.id });
    as(admin.headers);
    expect((await fin.validateExpenseAction(id)).error).toContain("refusé");
    await fin.updateExpenseAction(id, {}, form({ listingId: homeB, date: iso(plus(-1)), category: "REPAIR", description: "Chauffe-eau (devis 2)", amount: "1200", paidBy: "SIGMA", rebillToOwner: "on" }));
    expect((await db.expense.findUniqueOrThrow({ where: { id } })).approvalStatus).toBe("NOT_REQUIRED");
    expect((await fin.validateExpenseAction(id)).message).toContain("attend sa validation");
    as(ownerB.headers);
    expect(await owner.decideExpenseAction(id, true, {}, form())).toMatchObject({ message: "Dépense validée." });
    expect(await db.expense.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "VALIDATED", approvalStatus: "APPROVED" });
    expect(await db.financialEntry.count({ where: { expenseId: id } })).toBeGreaterThan(0);
    expect(await owner.decideExpenseAction(id, true, {}, form())).toEqual({ error: "Cette dépense n'attend plus votre validation." });
    expect(await db.auditLog.count({ where: { organizationId: org, targetId: id, action: { in: ["expense.approval_requested", "expense.refused", "expense.approved"] } } })).toBe(4);
  });

  it("a non-resident owner's statement carries the transfer section; « au nom du propriétaire » deducts what the owner collected", async () => {
    const month = iso(plus(-1)).slice(0, 7);
    const s = (await buildStatement(org, ownerB.id, month))!;
    expect(s.data.transfer).toMatchObject({ residency: "NON_RESIDENT", residenceCountry: "FR", accountLast4: "0189", swiftBic: "BNPAFRPP" });
    expect(JSON.stringify(s.data)).not.toContain("FR7630006");
    // A stay last month in ownerA's home, whose mandate is « au nom du propriétaire » (gestion à distance, 15 %).
    const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 3));
    const prev = iso(first).slice(0, 7);
    const b = await db.booking.create({ data: { organizationId: org, listingId: home, source: "DIRECT", guestName: "Séjour passé", checkIn: first, checkOut: new Date(first.getTime() + 2 * DAY), adults: 2, nightlyCents: 200_000, cleaningFeeCents: 20_000, serviceFeeCents: 0, totalCents: 220_000 } });
    await syncBookingFinance(db, b.id, { actorId: admin.id });
    const a = (await buildStatement(org, ownerA.id, prev))!;
    expect(a.data.transfer).toBeUndefined();
    const section = a.data.listings.find((l) => l.listingId === home)!;
    expect(section).toMatchObject({ ownerCollects: true, mandateType: "REMOTE_MANAGEMENT" });
    // Commission 15 % of 2 000, cleaning 200 to the owner: the owner collected 2 200, owes Sigma its 300 commission.
    expect(section.totals.commissionCents).toBe(30_000);
    expect(section.collectedCents).toBe(220_000);
    expect(a.data.summary.netDueCents).toBe(190_000);
    expect(a.data.summary.balanceCents).toBe(-30_000);
  });
});

describe("inspections", () => {
  let roomIds: string[] = [];

  it("associés describe the rooms and their reference photos; another organization finds nothing", async () => {
    expect(await quality.addRoomAction(home, {}, form({ name: "Salon", instructions: "Coussins" }))).toMatchObject({ message: "Pièce ajoutée." });
    await quality.addRoomAction(home, {}, form({ name: "Chambre" }));
    roomIds = (await db.inspectionRoom.findMany({ where: { listingId: home }, orderBy: { position: "asc" } })).map((r) => r.id);
    expect(await quality.updateRoomAction(roomIds[0], {}, form({ name: "Salon", instructions: "Coussins alignés" }, { photo: PNG }))).toMatchObject({ message: "Pièce enregistrée." });
    const ref = (await db.inspectionRoom.findUniqueOrThrow({ where: { id: roomIds[0] } })).referenceKey!;
    expect(ref).toMatch(new RegExp(`^inspections/${org}/${home}/ref-`));
    expect((await mediaGet(`/media/${ref}`, agent.headers)).status).toBe(200);
    for (const h of [otherAdmin.headers, ownerA.headers, new Headers()]) expect((await mediaGet(`/media/${ref}`, h)).status).toBe(404);
    as(otherAdmin.headers);
    expect(await quality.addRoomAction(home, {}, form({ name: "Pirate" }))).toEqual({ error: "Bien introuvable." });
    expect(await quality.updateRoomAction(roomIds[0], {}, form({ name: "Pirate" }))).toEqual({ error: "Pièce introuvable." });
    expect(await quality.deleteRoomAction(roomIds[1], {})).toEqual({ error: "Pièce introuvable." });
    await expect(inspections.startInspection(otherAdmin.actor, home)).rejects.toMatchObject({ status: 404 });
  });

  it("an agent inspects room by room and finishes only with a photo and a verdict for each; other agents and organizations find nothing", async () => {
    const { id } = await inspections.startInspection(agent.actor, home);
    as(agent.headers);
    expect((await insp.completeInspectionAction(id, {}, form())).error).toContain("Photo et verdict manquants");
    expect(await insp.recordCheckAction(id, roomIds[0], {}, form({ conforms: "yes" }, { photo: PNG }))).toMatchObject({ message: "Pièce enregistrée." });
    expect(await insp.recordCheckAction(id, roomIds[1], {}, form({ conforms: "no", note: "Lit défait" }, { photo: PNG }))).toMatchObject({ message: "Pièce enregistrée." });
    for (const h of [agentB.headers, otherAdmin.headers]) {
      as(h);
      expect(await insp.recordCheckAction(id, roomIds[0], {}, form({ conforms: "no" }))).toEqual({ error: "Inspection introuvable." });
      expect(await insp.completeInspectionAction(id, {}, form())).toEqual({ error: "Inspection introuvable." });
    }
    expect(await inspections.getInspection(agentB.actor, id)).toBeNull();
    expect(await inspections.getInspection(otherAdmin.actor, id)).toBeNull();
    expect(await inspections.getInspection(admin.actor, id)).not.toBeNull();
    as(agent.headers);
    expect(await insp.completeInspectionAction(id, {}, form({ notes: "RAS sauf chambre" }))).toEqual({ message: "Inspection terminée : 50 % des pièces conformes." });
    expect(await insp.recordCheckAction(id, roomIds[0], {}, form({ conforms: "no" }))).toEqual({ error: "Cette inspection est terminée." });
    const photo = (await db.inspectionCheck.findFirstOrThrow({ where: { inspectionId: id, roomId: roomIds[1] } })).photoKey!;
    expect((await mediaGet(`/media/${photo}`, admin.headers)).status).toBe(200);
    expect((await mediaGet(`/media/${photo}`, otherAdmin.headers)).status).toBe(404);
  });

  it("the random spot-check draws a home cleaned in the last days, for the associé", async () => {
    await expect(inspections.drawSpotCheck(agent.actor)).rejects.toMatchObject({ status: 403 });
    await expect(inspections.drawSpotCheck(admin.actor)).rejects.toMatchObject({ code: "NOTHING_TO_DRAW" });
    const start = new Date(plus(-1).getTime() + 10 * 3_600_000);
    await db.task.create({ data: { organizationId: org, listingId: home, type: "CLEANING", status: "DONE", scheduledDate: plus(-1), startsAt: start, endsAt: new Date(start.getTime() + 3 * 3_600_000), startedAt: start, completedAt: new Date(start.getTime() + 2 * 3_600_000) } });
    const r = await inspections.drawSpotCheck(admin.actor, 0.5);
    expect(r.listingId).toBe(home);
    expect(await db.inspection.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ kind: "SPOT_CHECK", inspectorId: admin.id, status: "IN_PROGRESS" });
    await expect(inspections.drawSpotCheck(otherAdmin.actor)).rejects.toMatchObject({ code: "NOTHING_TO_DRAW" });
  });
});

describe("stocks and preventive maintenance", () => {
  it("a count at or below the minimum creates one restock task; another organization finds nothing", async () => {
    expect(await quality.addStockItemAction(home, {}, form({ name: "Savon", category: "AMENITIES", unit: "flacon", quantity: "8", minQuantity: "3" }))).toMatchObject({ message: "Article ajouté." });
    const item = await db.stockItem.findFirstOrThrow({ where: { listingId: home, name: "Savon" } });
    as(agent.headers);
    expect(await stocks.countStockAction(item.id, {}, form({ quantity: "5" }))).toMatchObject({ message: "Compté." });
    expect((await stocks.countStockAction(item.id, {}, form({ quantity: "2" }))).message).toContain("tâche créée");
    expect((await stocks.countStockAction(item.id, {}, form({ quantity: "1" }))).message).not.toContain("tâche créée");
    const restock = await db.task.findMany({ where: { organizationId: org, listingId: home, title: "Réapprovisionner : Savon" } });
    expect(restock).toHaveLength(1);
    as(otherAdmin.headers);
    expect(await stocks.countStockAction(item.id, {}, form({ quantity: "50" }))).toEqual({ error: "Article introuvable." });
    expect(await quality.deleteStockItemAction(item.id, {})).toEqual({ error: "Article introuvable." });
    expect((await db.stockItem.findUniqueOrThrow({ where: { id: item.id } })).quantity).toBe(1);
  });

  it("the worker creates the maintenance task before it is due, once, and moves the plan when it is done", async () => {
    expect(await quality.addPlanAction(home, {}, form({ equipment: "AIR_CONDITIONING", label: "Filtres climatisation", intervalDays: "90", leadDays: "7", nextDueOn: iso(plus(5)) }))).toMatchObject({ message: "Plan de maintenance ajouté." });
    const plan = await db.maintenancePlan.findFirstOrThrow({ where: { listingId: home } });
    as(otherAdmin.headers);
    expect(await quality.deletePlanAction(plan.id, {})).toEqual({ error: "Plan introuvable." });
    expect(await quality.addPlanAction(home, {}, form({ equipment: "POOL", label: "Pirate", intervalDays: "10", nextDueOn: iso(plus(1)) }))).toEqual({ error: "Bien introuvable." });
    await runPreventiveMaintenance(today);
    const withTask = await db.maintenancePlan.findUniqueOrThrow({ where: { id: plan.id } });
    expect(withTask.openTaskId).toBeTruthy();
    const task = await db.task.findUniqueOrThrow({ where: { id: withTask.openTaskId! } });
    expect(task).toMatchObject({ title: "Maintenance : Filtres climatisation", type: "OTHER", organizationId: org });
    await runPreventiveMaintenance(today);
    expect(await db.task.count({ where: { organizationId: org, title: "Maintenance : Filtres climatisation" } })).toBe(1);
    await db.task.update({ where: { id: task.id }, data: { status: "DONE", startedAt: new Date(), completedAt: new Date() } });
    await runPreventiveMaintenance(today);
    const moved = await db.maintenancePlan.findUniqueOrThrow({ where: { id: plan.id } });
    expect(moved.openTaskId).toBeNull();
    expect(iso(moved.lastDoneOn!)).toBe(iso(today));
    expect(iso(moved.nextDueOn)).toBe(iso(plus(90)));
  });
});

describe("quality score, compliance certificate, vault", () => {
  it("scores the home, stores one snapshot a day, alerts on a drop", async () => {
    const r = await homeQuality(org, home, today);
    expect(r.components.inspections).toBe(50);
    expect(r.score).not.toBeNull();
    await db.qualityScore.create({ data: { organizationId: org, listingId: home, computedOn: plus(-1), score: 100 } });
    const run = await runQualityScores(today, { organizationId: org });
    expect(run.alerts).toBeGreaterThanOrEqual(1);
    await runQualityScores(today, { organizationId: org });
    const rows = await db.qualityScore.findMany({ where: { listingId: home, computedOn: today } });
    expect(rows).toHaveLength(1);
    expect(rows[0].alerted).toBe(true);
    expect(await db.qualityScore.count({ where: { organizationId: otherOrg } })).toBe(0);
  });

  it("the certificate is the home's owner's and the associés' only; insurance from the vault counts", async () => {
    await db.listing.update({ where: { id: home }, data: { licenseNumber: `80-14/${TAG}`, licenseExpiresAt: plus(400) } });
    let c = (await homeCompliance(org, home, today))!;
    expect(c.checks.find((x) => x.key === "insurance")!.status).toBe("MISSING");
    as(ownerA.headers);
    expect(await owner.addVaultDocumentAction({}, form({ kind: "MANDATE", title: "Faux mandat" }, { file: PDF }))).toEqual({ error: "Accès refusé." });
    expect(await owner.addVaultDocumentAction({}, form({ kind: "INSURANCE", title: "Attestation multirisque", listingId: home, validUntil: iso(plus(200)) }, { file: PDF }))).toMatchObject({ message: "Document ajouté." });
    const doc = await db.ownerDocument.findFirstOrThrow({ where: { ownerId: ownerA.id, kind: "INSURANCE" } });
    expect(doc).toMatchObject({ addedByOwner: true, uploadedById: ownerA.id });
    as(ownerB.headers);
    expect(await owner.addVaultDocumentAction({}, form({ kind: "INSURANCE", title: "Chez A", listingId: home }, { file: PDF }))).toEqual({ error: "Bien introuvable pour ce propriétaire." });
    c = (await homeCompliance(org, home, today))!;
    expect(c.checks.find((x) => x.key === "insurance")!.status).toBe("OK");
    expect(c.checks.find((x) => x.key === "license")!.status).toBe("OK");
    for (const [who, h, status] of [["owner", ownerA.headers, 200], ["admin", admin.headers, 200], ["other owner", ownerB.headers, 404], ["agent", agent.headers, 404], ["other org", otherAdmin.headers, 404], ["anonymous", new Headers(), 404]] as const) {
      expect((await cert(home, h)).status, who).toBe(status);
    }
    const res = await cert(home, ownerA.headers);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    const text = pdfTexts(new Uint8Array(await res.arrayBuffer())).join(" ");
    expect(text).toContain("Certificat de conformité du logement");
    expect(text).toContain(`80-14/${TAG}`);
    expect((await cert(otherHome, ownerA.headers)).status).toBe(404);
    expect(await db.auditLog.count({ where: { organizationId: org, action: "compliance_certificate.generated", targetId: home } })).toBe(3);
  });
});
