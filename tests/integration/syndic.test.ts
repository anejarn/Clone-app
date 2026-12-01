import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/generated/prisma/enums";

/**
 * V2-5, syndic de copropriété, through the real functions, actions and routes, with row-level security on
 * (runInOrganization: the code under test is confined to its organization as in a request).
 *
 * Mechanics: structure (keys checked against their total, owners' shares), budget adopted, provisional calls whose items
 * add up exactly, payments to the oldest call first, cancellation, reminders (once per level), supplier invoices and the
 * year-end regularisation (actual − provisions), invitation of a copropriétaire (role COOWNER) and a second copropriété
 * linked to the same account, assembly convened → votes weighted by tantièmes, once per lot, immutable → results frozen
 * at closing and the PV.
 *
 * Isolation: a copropriétaire sees nothing of a copropriété they don't belong to (same organization or another), no
 * other copropriétaire's name in the impayés unless council rules allow it, no file, assembly or vote of another
 * copropriété; a COOWNER account gets no admin page, action or API, nor the owner or partner portal; another
 * organization's associés and the database itself (RLS) see none of these rows. Sigma's own journal is untouched.
 */
const ctx = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => ctx.headers,
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), updateTag: vi.fn(), refresh: vi.fn() }));

const { db } = await import("@/lib/server/db");
const { runInOrganization } = await import("@/lib/server/db-scope");
const setup = await import("@/lib/server/syndic/setup");
const accounts = await import("@/lib/server/syndic/accounts");
const assemblies = await import("@/lib/server/syndic/assemblies");
const tickets = await import("@/lib/server/syndic/tickets");
const { coownerDashboard } = await import("@/lib/server/syndic/dashboard");
const { readCoproFile } = await import("@/lib/server/syndic/files");
const { memberships } = await import("@/lib/server/syndic/coowner");
const { acceptWithNewAccount } = await import("@/lib/server/invitations");
const { checkAccess, requireAdminAction, requireCoownerAction } = await import("@/lib/server/authz");
const { ADMIN_SECTIONS } = await import("@/lib/admin/sections");
const { setNotifier } = await import("@/lib/notifications");
const staffActions = await import("@/app/admin/syndic/actions");
const portalActions = await import("@/app/copropriete/actions");
const { GET: fileRoute } = await import("@/app/copropriete/[id]/fichiers/[fileId]/route");
const { GET: pvRoute } = await import("@/app/copropriete/[id]/assemblees/[agId]/pv/route");
const { GET: staffFileRoute } = await import("@/app/admin/syndic/fichiers/[fileId]/route");
const { sigmaOrgId } = await import("./helpers");
const { signedInMember } = await import("./staff");
const { pdfText } = await import("../support/pdf-text");

type Authorized = import("@/lib/server/authz").Authorized;
type Notification = import("@/lib/notifications").Notification;

const sigma = await sigmaOrgId();
const TAG = `SY${Date.now()}`;
const sent: Notification[] = [];
const createdUsers: string[] = [];
let otherOrg: string;
let admin: { id: string; actor: Authorized; headers: Headers };
let otherAdmin: { id: string; actor: Authorized; headers: Headers };
let agent: { id: string; actor: Authorized; headers: Headers };
let coproA: string;
let coproB: string;
let coproC: string;
let generalA: string;
let liftA: string;
const lot: Record<string, string> = {};
const owner: Record<string, string> = {};
let budgetId: string;
let coowner1: { id: string; headers: Headers; actor: Authorized };
let coowner2: { id: string; headers: Headers; actor: Authorized };
let coowner3: { id: string; headers: Headers; actor: Authorized };
let fileB: string;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);

const sigmaScope = <T,>(fn: () => Promise<T>) => runInOrganization(sigma, fn);
const as = (h: Headers) => {
  ctx.headers = h;
};
function form(values: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.append(k, v);
  return f;
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysFromNow = (n: number) => iso(new Date(Date.now() + n * 86_400_000));

async function member(role: Role, organizationId: string, twoFactor = true) {
  const m = await signedInMember({ role, organizationId, twoFactor, name: `${role} ${TAG}` });
  createdUsers.push(m.user.id);
  return { id: m.user.id, headers: m.headers, actor: { user: { id: m.user.id, name: m.user.name, email: m.user.email, role, twoFactorEnabled: twoFactor }, organizationId } as Authorized };
}

beforeAll(async () => {
  setNotifier({ name: "test", channels: ["email"], send: async (n) => (sent.push(n), { delivered: true, channel: "email" }) });
  otherOrg = (await db.organization.create({ data: { name: "Autre syndic", slug: `sy-${TAG.toLowerCase()}` } })).id;
  admin = await member("ADMIN", sigma);
  agent = await member("AGENT", sigma);
  otherAdmin = await member("ADMIN", otherOrg);
  await sigmaScope(async () => {
    coproA = (await setup.createCopropriete(admin.actor, { name: `Résidence A ${TAG}`, address: "1 rue de test", city: "Marrakech", generalTotal: 1000 })).id;
    coproB = (await setup.createCopropriete(admin.actor, { name: `Résidence B ${TAG}`, address: "", city: "", generalTotal: 100 })).id;
  });
  coproC = (await runInOrganization(otherOrg, () => setup.createCopropriete(otherAdmin.actor, { name: `Résidence C ${TAG}`, address: "", city: "", generalTotal: 1000 }))).id;
  generalA = (await db.coproKey.findFirstOrThrow({ where: { coproprieteId: coproA, kind: "GENERAL" } })).id;
  await sigmaScope(async () => {
    const b = await setup.addBuilding(admin.actor, coproA, "Bâtiment A");
    for (const [n, building] of [["L1", b.id], ["L2", b.id], ["L3", null]] as const) lot[n] = (await setup.saveLot(admin.actor, coproA, { number: n, type: "APARTMENT", floor: 1, surfaceM2: 80, buildingId: building })).id;
    lot.B1 = (await setup.saveLot(admin.actor, coproB, { number: "B1", type: "APARTMENT", floor: null, surfaceM2: null, buildingId: null })).id;
    liftA = (await setup.saveKey(admin.actor, coproA, { name: "Ascenseur", totalTantiemes: 1000, buildingId: b.id })).id;
    for (const o of ["o1", "o2", "o3", "o4"]) owner[o] = (await setup.saveOwner(admin.actor, coproA, { name: `Owner ${o} ${TAG}`, email: `${o}-${TAG.toLowerCase()}@test.sigma.test`, phone: "" })).id;
    owner.o5 = (await setup.saveOwner(admin.actor, coproB, { name: `Owner o5 ${TAG}`, email: `o1-${TAG.toLowerCase()}@test.sigma.test`, phone: "" })).id;
    await setup.setOwnership(admin.actor, coproA, lot.L1, [{ ownerId: owner.o1, shareBps: 10_000 }]);
    await setup.setOwnership(admin.actor, coproA, lot.L2, [{ ownerId: owner.o2, shareBps: 10_000 }]);
    await setup.setOwnership(admin.actor, coproA, lot.L3, [{ ownerId: owner.o3, shareBps: 5000 }, { ownerId: owner.o4, shareBps: 5000 }]);
    await setup.setOwnership(admin.actor, coproB, lot.B1, [{ ownerId: owner.o5, shareBps: 10_000 }]);
  });
}, 60_000);

afterAll(async () => {
  setNotifier(undefined);
  const copros = [coproA, coproB, coproC].filter(Boolean);
  await db.invitation.deleteMany({ where: { coproOwner: { coproprieteId: { in: copros } } } });
  await db.copropriete.deleteMany({ where: { id: { in: copros } } });
  await db.auditLog.deleteMany({ where: { OR: [{ organizationId: otherOrg }, ...copros.map((id) => ({ details: { path: ["coproprieteId"], equals: id } })), { actorId: { in: createdUsers } }] } });
  await db.user.deleteMany({ where: { OR: [{ organizationId: otherOrg }, { id: { in: createdUsers } }] } });
  await db.organization.delete({ where: { id: otherOrg } });
}, 60_000);

describe("structure", () => {
  it("a key is used only once its tantièmes add up to its total; owners' shares make 100 %", async () => {
    await sigmaScope(async () => {
      const bad = await setup.setTantiemes(admin.actor, coproA, generalA, new Map([[lot.L1, 600], [lot.L2, 300], [lot.L3, 99]]));
      expect(bad).toMatchObject({ ok: false, sum: 999, diff: -1 });
      const b = await accounts.createBudget(admin.actor, coproA, 2026, false);
      budgetId = b.id;
      await accounts.addBudgetLine(admin.actor, coproA, budgetId, { category: "CLEANING", label: "Nettoyage", keyId: generalA, amountCents: 1_200_001 });
      await accounts.addBudgetLine(admin.actor, coproA, budgetId, { category: "ELEVATOR", label: "Ascenseur", keyId: liftA, amountCents: 400_000 });
      await expect(accounts.adoptBudget(admin.actor, coproA, budgetId)).rejects.toMatchObject({ code: "KEY_INVALID" });
      expect(await setup.setTantiemes(admin.actor, coproA, generalA, new Map([[lot.L1, 600], [lot.L2, 300], [lot.L3, 100]]))).toMatchObject({ ok: true });
      expect(await setup.setTantiemes(admin.actor, coproA, liftA, new Map([[lot.L1, 400], [lot.L2, 600]]))).toMatchObject({ ok: true });
      await setup.setTantiemes(admin.actor, coproB, (await db.coproKey.findFirstOrThrow({ where: { coproprieteId: coproB } })).id, new Map([[lot.B1, 100]]));
      await expect(setup.setOwnership(admin.actor, coproA, lot.L3, [{ ownerId: owner.o3, shareBps: 5000 }, { ownerId: owner.o4, shareBps: 4000 }])).rejects.toMatchObject({ code: "INVALID_SHARES" });
      // A lot of another copropriété, an owner of another copropriété: refused (« introuvable »).
      await expect(setup.setOwnership(admin.actor, coproA, lot.L1, [{ ownerId: owner.o5, shareBps: 10_000 }])).rejects.toMatchObject({ status: 404 });
      await accounts.adoptBudget(admin.actor, coproA, budgetId);
      await expect(accounts.addBudgetLine(admin.actor, coproA, budgetId, { category: "OTHER", label: "x", keyId: generalA, amountCents: 1 })).rejects.toMatchObject({ code: "BUDGET_ADOPTED" });
    });
  });
});

describe("calls, payments, reminders", () => {
  it("a provisional call's items add up exactly; a lot with two owners gets one item each", async () => {
    const before = await db.financialEntry.count();
    const c = await sigmaScope(() => accounts.issueProvisionalCall(admin.actor, coproA, budgetId, 1, daysFromNow(-60)));
    const call = await db.coproCall.findUniqueOrThrow({ where: { id: c.id }, include: { items: true } });
    // Q1: 1 200 001 / 4 → 300 001 + 400 000 / 4 = 100 000; fund 5 % × 1 600 001 = 80 000 / 4 = 20 000.
    expect(call).toMatchObject({ totalCents: 420_001, budgetCents: 400_001, worksFundCents: 20_000, kind: "PROVISIONAL", periodIndex: 1 });
    expect(call.items.reduce((s, i) => s + i.amountCents, 0)).toBe(420_001);
    expect(call.items.filter((i) => i.lotId === lot.L3).map((i) => i.ownerId).sort()).toEqual([owner.o3, owner.o4].sort());
    // L3 has no lift tantièmes: only general charges and the fund.
    for (const i of call.items.filter((x) => x.lotId === lot.L3)) expect(Object.keys(i.detail as object)).toEqual([generalA]);
    await expect(sigmaScope(() => accounts.issueProvisionalCall(admin.actor, coproA, budgetId, 1))).rejects.toMatchObject({ code: "CALL_EXISTS" });
    // Copropriétaires with an e-mail are told.
    expect(sent.filter((n) => n.kind === "syndic-call")).toHaveLength(4);
    // Never in the organization's own journal.
    expect(await db.financialEntry.count()).toBe(before);
  });

  it("payments settle the oldest call first; partial, cancelled; balances per owner and lot", async () => {
    const o1Due = (await db.coproCallItem.findMany({ where: { ownerId: owner.o1 } })).reduce((s, i) => s + i.amountCents, 0);
    await sigmaScope(async () => {
      await accounts.recordPayment(admin.actor, coproA, { ownerId: owner.o1, amountCents: 100_000, method: "TRANSFER", receivedOn: daysFromNow(-40), reference: "VIR1", note: "" });
      const p2 = await accounts.recordPayment(admin.actor, coproA, { ownerId: owner.o1, amountCents: 50_000, method: "CASH", receivedOn: daysFromNow(-35), reference: "", note: "" });
      await expect(accounts.recordPayment(admin.actor, coproA, { ownerId: owner.o5, amountCents: 1, method: "CASH", receivedOn: daysFromNow(-1), reference: "", note: "" })).rejects.toMatchObject({ status: 404 });
      await expect(accounts.recordPayment(admin.actor, coproA, { ownerId: owner.o1, amountCents: 1, method: "CASH", receivedOn: daysFromNow(3), reference: "", note: "" })).rejects.toMatchObject({ code: "INVALID_DATE" });
      let s = await accounts.ownerStatement(sigma, coproA, owner.o1);
      expect(s.account.balanceCents).toBe(o1Due - 150_000);
      expect(s.lines[0]).toMatchObject({ state: "PARTIAL", paidCents: 150_000, overdue: true });
      await accounts.cancelPayment(admin.actor, coproA, p2.id, "Chèque sans provision");
      await expect(accounts.cancelPayment(admin.actor, coproA, p2.id, "encore")).rejects.toMatchObject({ code: "ALREADY_CANCELLED" });
      s = await accounts.ownerStatement(sigma, coproA, owner.o1);
      expect(s.account.balanceCents).toBe(o1Due - 100_000);
      await accounts.recordPayment(admin.actor, coproA, { ownerId: owner.o2, amountCents: (await db.coproCallItem.findFirstOrThrow({ where: { ownerId: owner.o2 } })).amountCents + 5000, method: "CHEQUE", receivedOn: daysFromNow(-10), reference: "", note: "" });
      const acc = await accounts.coproAccounts(sigma, coproA);
      expect(acc.owners.find((o) => o.ownerId === owner.o2)!.account).toMatchObject({ balanceCents: -5000, advanceCents: 5000, overdueCents: 0 });
      expect(acc.lots.find((l) => l.lotId === lot.L1)!.overdueCents).toBe(o1Due - 100_000);
      expect(acc.ownersInArrears).toBe(3); // o1, o3, o4
      expect(acc.collectionRateBps).toBeGreaterThan(0);
      expect(acc.collectionRateBps).toBeLessThan(10_000);
    });
  });

  it("reminders: one per copropriétaire and level, journaled, e-mailed; not twice", async () => {
    const r1 = await sigmaScope(() => accounts.sendDueReminders(admin.actor, sigma, coproA));
    expect(r1).toEqual({ sent: 3, delivered: 3 });
    const rows = await db.coproReminder.findMany({ where: { coproprieteId: coproA } });
    expect(rows.every((r) => r.level === 1)).toBe(true);
    expect(await sigmaScope(() => accounts.sendDueReminders(admin.actor, sigma, coproA))).toEqual({ sent: 0, delivered: 0 });
    // 60 days late: level 2 (default delays 15, 45, 90).
    const later = await sigmaScope(() => accounts.sendDueReminders(admin.actor, sigma, coproA, daysFromNow(35)));
    expect(later.sent).toBe(3);
    expect(await db.coproReminder.count({ where: { coproprieteId: coproA, level: 2 } })).toBe(3);
    expect(await db.auditLog.count({ where: { action: "syndic.reminder_sent", details: { path: ["coproprieteId"], equals: coproA } } })).toBe(6);
    const letter = await sigmaScope(() => accounts.reminderLetter(sigma, coproA, rows[0].id));
    expect(letter!.lines.length).toBeGreaterThan(0);
  });

  it("supplier invoices, then the year-end regularisation: actual − provisions, exactly", async () => {
    await sigmaScope(async () => {
      for (const i of [2, 3, 4]) await accounts.issueProvisionalCall(admin.actor, coproA, budgetId, i, daysFromNow(-30));
      const line = await db.coproBudgetLine.findFirstOrThrow({ where: { budgetId, keyId: liftA } });
      await accounts.addInvoice(admin.actor, coproA, { supplier: "Ascenseurs test", number: "F1", invoiceDate: "2026-06-01", amountCents: 500_000, category: "ELEVATOR", budgetLineId: line.id, description: "" }, PNG);
      await accounts.addInvoice(admin.actor, coproA, { supplier: "Nettoyage test", number: "F2", invoiceDate: "2026-07-01", amountCents: 1_000_000, category: "CLEANING", budgetLineId: null, description: "" }, null);
      const inv = await accounts.listInvoices(sigma, coproA, 2026);
      expect(inv).toHaveLength(2);
      await accounts.markInvoicePaid(admin.actor, coproA, inv[0].id, daysFromNow(-1), "TRANSFER");
      const view = await accounts.budgetView(sigma, coproA, 2026);
      expect(view).toMatchObject({ budgetCents: 1_600_001, actualCents: 1_500_000, unlinkedCents: 1_000_000 });
      const r = await accounts.closeYear(admin.actor, coproA, budgetId);
      // Provisions called (budget part only): 1 600 001; actual 1 500 000.
      expect(r.totalCents).toBe(-100_001);
      const reg = await db.coproCall.findUniqueOrThrow({ where: { id: r.id }, include: { items: true } });
      expect(reg.items.reduce((s, i) => s + i.amountCents, 0)).toBe(-100_001);
      expect((await db.coproBudget.findUniqueOrThrow({ where: { id: budgetId } })).status).toBe("CLOSED");
      await expect(accounts.closeYear(admin.actor, coproA, budgetId)).rejects.toMatchObject({ code: "BUDGET_NOT_ADOPTED" });
    });
  });
});

describe("copropriétaires' accounts", () => {
  it("an invitation creates a COOWNER account linked to its copropriétaire; a second copropriété is linked at once", async () => {
    as(admin.headers);
    const r = await sigmaScope(() => setup.giveCoownerAccess(admin.actor, coproA, owner.o1));
    expect("issued" in r).toBe(true);
    const token = ("issued" in r ? r.issued.link : "").split("/invitation/")[1];
    const acc = await acceptWithNewAccount(token, { name: `Coowner one ${TAG}`, password: "motdepasse-coowner" });
    createdUsers.push(acc.userId);
    expect(acc.role).toBe("COOWNER");
    expect((await db.coproOwner.findUniqueOrThrow({ where: { id: owner.o1 } })).userId).toBe(acc.userId);
    // o5 (copropriété B) has the same e-mail: linked to the same account without a new invitation.
    expect(await sigmaScope(() => setup.giveCoownerAccess(admin.actor, coproB, owner.o5))).toEqual({ linked: true });
    expect((await memberships({ userId: acc.userId, organizationId: sigma })).map((m) => m.coproprieteId).sort()).toEqual([coproA, coproB].sort());
    await expect(sigmaScope(() => setup.giveCoownerAccess(admin.actor, coproA, owner.o1))).rejects.toMatchObject({ code: "COOWNER_LINKED" });
    // The role is never given from Utilisateurs.
    const { changeUserRole } = await import("@/lib/server/admin/users");
    await expect(changeUserRole(admin.actor, agent.id, "COOWNER")).rejects.toMatchObject({ code: "COOWNER_ROLE" });
    coowner1 = { id: acc.userId, headers: new Headers(), actor: { user: { id: acc.userId, name: "c1", email: "", role: "COOWNER", twoFactorEnabled: false }, organizationId: sigma } };
    const { signIn } = await import("./staff");
    coowner1.headers = await signIn((await db.user.findUniqueOrThrow({ where: { id: acc.userId } })).email, { password: "motdepasse-coowner" });
  });

  it("other copropriétaires: a COOWNER of copropriété A only (o2), and of the shared lot (o3)", async () => {
    coowner2 = await member("COOWNER", sigma, false);
    coowner3 = await member("COOWNER", sigma, false);
    await db.coproOwner.update({ where: { id: owner.o2 }, data: { userId: coowner2.id } });
    await db.coproOwner.update({ where: { id: owner.o3 }, data: { userId: coowner3.id } });
    // A COOWNER of another organization can't be linked (database trigger).
    const stranger = await member("COOWNER", otherOrg, false);
    await expect(db.coproOwner.update({ where: { id: owner.o4 }, data: { userId: stranger.id } })).rejects.toThrow();
  });
});

describe("tickets", () => {
  it("a copropriétaire reports a ticket with a photo; the team follows it; others see it without the reporter", async () => {
    const t = await sigmaScope(() => tickets.createTicketAsCoowner(coowner2.actor, { userId: coowner2.id, organizationId: sigma }, coproA, { area: "ELEVATOR", title: "Ascenseur bloqué", description: "Au 2e", buildingId: null }, [PNG]));
    await sigmaScope(() => tickets.updateTicket(admin.actor, t.id, { status: "IN_PROGRESS", assigneeId: agent.id, supplier: "Ascensoriste", comment: "Technicien demain" }));
    // The agent sees it (assigned) and resolves it.
    expect((await sigmaScope(() => tickets.staffTickets(agent.actor))).map((x) => x.id)).toContain(t.id);
    await sigmaScope(() => tickets.updateTicket(agent.actor, t.id, { status: "RESOLVED" }));
    const seen = await sigmaScope(() => tickets.coownerTicket({ userId: coowner1.id, organizationId: sigma }, coproA, t.id));
    expect(seen).toMatchObject({ status: "RESOLVED", mine: false });
    expect(seen!.events.every((e) => e.who !== "you")).toBe(true);
    expect(JSON.stringify(seen)).not.toContain(coowner2.id);
    // Copropriété B's member who is not of A gets nothing of A.
    await expect(sigmaScope(() => tickets.coownerTickets({ userId: coowner2.id, organizationId: sigma }, coproB))).rejects.toMatchObject({ status: 404 });
    // A COOWNER cannot create a ticket in a copropriété they don't belong to.
    await expect(sigmaScope(() => tickets.createTicketAsCoowner(coowner2.actor, { userId: coowner2.id, organizationId: sigma }, coproB, { area: "OTHER", title: "Intrusion", description: "", buildingId: null }))).rejects.toMatchObject({ status: 404 });
    // A photo of copropriété B (staff ticket) is not served to coowner2.
    const tb = await sigmaScope(() => tickets.createTicketAsStaff(admin.actor, coproB, { area: "GARDEN", title: "Arrosage", description: "", buildingId: null }, [PNG]));
    fileB = (await db.coproFile.findFirstOrThrow({ where: { ticketId: tb.id } })).id;
    expect(await sigmaScope(() => readCoproFile({ organizationId: sigma, coowner: { userId: coowner2.id, organizationId: sigma } }, fileB))).toBeNull();
    expect(await sigmaScope(() => readCoproFile({ organizationId: sigma, coowner: { userId: coowner1.id, organizationId: sigma } }, fileB))).not.toBeNull();
    // Routes: the portal route with the copropriétaire's session.
    const res = await fileRoute(new Request(`http://localhost:3100/copropriete/${coproB}/fichiers/${fileB}`, { headers: coowner2.headers }), { params: Promise.resolve({ id: coproB, fileId: fileB }) });
    expect(res.status).toBe(404);
    const ok = await fileRoute(new Request(`http://localhost:3100/copropriete/${coproB}/fichiers/${fileB}`, { headers: coowner1.headers }), { params: Promise.resolve({ id: coproB, fileId: fileB }) });
    expect(ok.status).toBe(200);
    // The staff route refuses an agent a photo of a ticket not assigned to them, and every COOWNER.
    expect((await staffFileRoute(new Request("http://localhost:3100/x", { headers: agent.headers }), { params: Promise.resolve({ fileId: fileB }) })).status).toBe(404);
    expect((await staffFileRoute(new Request("http://localhost:3100/x", { headers: coowner1.headers }), { params: Promise.resolve({ fileId: fileB }) })).status).toBe(404);
  });
});

describe("assemblée générale", () => {
  let agId: string;
  let res1: string;
  let res3: string;

  it("convened: agenda, window, convocations e-mailed with the PDF", async () => {
    const scheduledAt = new Date(Date.now() + 30 * 86_400_000);
    await sigmaScope(async () => {
      agId = (await assemblies.createAssembly(admin.actor, coproA, { title: `AG ${TAG}`, kind: "ORDINARY", scheduledAt, place: "Salle commune", visioUrl: "" })).id;
      await expect(assemblies.conveneAssembly(admin.actor, coproA, agId, { voteOpensAt: new Date(Date.now() - 60_000), voteClosesAt: scheduledAt })).rejects.toMatchObject({ code: "NO_RESOLUTION" });
      res1 = (await assemblies.addResolution(admin.actor, coproA, agId, { title: "Approbation des comptes", description: "", keyId: null, majority: "SIMPLE", thresholdBps: null, headcountBps: null })).id;
      await assemblies.addResolution(admin.actor, coproA, agId, { title: "Travaux", description: "", keyId: null, majority: "ABSOLUTE", thresholdBps: null, headcountBps: null });
      res3 = (await assemblies.addResolution(admin.actor, coproA, agId, { title: "Ascenseur", description: "", keyId: liftA, majority: "DOUBLE", thresholdBps: null, headcountBps: null })).id;
      const r2 = await db.coproResolution.findFirstOrThrow({ where: { assemblyId: agId, position: 2 } });
      expect(r2.thresholdBps).toBe(5000); // the copropriété's default
      await expect(assemblies.conveneAssembly(admin.actor, coproA, agId, { voteOpensAt: new Date(Date.now() - 60_000), voteClosesAt: new Date(scheduledAt.getTime() + 1000) })).rejects.toMatchObject({ code: "INVALID_DATE" });
      const before = sent.length;
      const r = await assemblies.conveneAssembly(admin.actor, coproA, agId, { voteOpensAt: new Date(Date.now() - 60_000), voteClosesAt: scheduledAt });
      expect(r).toEqual({ recipients: 4, delivered: 4 });
      const mail = sent.slice(before).find((n) => n.kind === "syndic-convocation")!;
      expect(mail.attachments?.[0].contentType).toBe("application/pdf");
      expect(await pdfText(mail.attachments![0].bytes)).toContain("Approbation des comptes");
      await expect(assemblies.addResolution(admin.actor, coproA, agId, { title: "Trop tard", description: "", keyId: null, majority: "SIMPLE", thresholdBps: null, headcountBps: null })).rejects.toMatchObject({ code: "ASSEMBLY_CONVENED" });
    });
  });

  it("votes: once per lot, weighted by tantièmes, immutable; never another's lot or copropriété", async () => {
    const v1 = { userId: coowner1.id, organizationId: sigma };
    const v2 = { userId: coowner2.id, organizationId: sigma };
    const v3 = { userId: coowner3.id, organizationId: sigma };
    await sigmaScope(async () => {
      await assemblies.castVote(coowner1.actor, v1, coproA, { resolutionId: res1, lotId: lot.L1, choice: "FOR" });
      await expect(assemblies.castVote(coowner1.actor, v1, coproA, { resolutionId: res1, lotId: lot.L1, choice: "AGAINST" })).rejects.toMatchObject({ code: "ALREADY_VOTED" });
      await expect(assemblies.castVote(coowner2.actor, v2, coproA, { resolutionId: res1, lotId: lot.L1, choice: "AGAINST" })).rejects.toMatchObject({ status: 404 });
      await assemblies.castVote(coowner2.actor, v2, coproA, { resolutionId: res1, lotId: lot.L2, choice: "AGAINST" });
      await assemblies.castVote(coowner3.actor, v3, coproA, { resolutionId: res1, lotId: lot.L3, choice: "ABSTAIN" });
      // L3 has no lift tantièmes: it doesn't vote on resolution 3.
      await expect(assemblies.castVote(coowner3.actor, v3, coproA, { resolutionId: res3, lotId: lot.L3, choice: "FOR" })).rejects.toMatchObject({ code: "NO_TANTIEMES" });
      await assemblies.castVote(coowner1.actor, v1, coproA, { resolutionId: res3, lotId: lot.L1, choice: "FOR" });
      // Copropriété B's member (coowner1 is) can't use a resolution of A through B.
      await expect(assemblies.castVote(coowner1.actor, v1, coproB, { resolutionId: res1, lotId: lot.B1, choice: "FOR" })).rejects.toMatchObject({ status: 404 });
      // No running tally for copropriétaires.
      const view = await assemblies.coownerAssembly(v2, coproA, agId);
      expect(view!.open).toBe(true);
      expect(view!.resolutions[0].result).toBeNull();
      expect(view!.resolutions[0].lots[0]).toMatchObject({ choice: "AGAINST", weight: 300 });
    });
    // Through the portal action too (journaled), and the co-owner of the same lot is refused once voted.
    as(coowner3.headers);
    const r2 = await db.coproResolution.findFirstOrThrow({ where: { assemblyId: agId, position: 2 } });
    expect(await portalActions.voteAction(coproA, r2.id, lot.L3, {}, form({ choice: "FOR" }))).toMatchObject({ message: expect.any(String) });
    expect((await portalActions.voteAction(coproA, r2.id, lot.L3, {}, form({ choice: "FOR" }))).error).toBeTruthy();
    // Immutable in the database.
    await expect(db.coproVote.updateMany({ where: { resolutionId: res1 }, data: { choice: "FOR" } })).rejects.toThrow(/immutable/);
    await expect(db.coproVote.deleteMany({ where: { resolutionId: res1 } })).rejects.toThrow(/immutable/);
    expect(await db.auditLog.count({ where: { action: "syndic.vote_cast", details: { path: ["assemblyId"], equals: agId } } })).toBe(5);
  });

  it("closing computes and freezes the results; the PV lists them", async () => {
    const res = await sigmaScope(() => assemblies.closeAssembly(admin.actor, coproA, agId));
    expect(res.map((r) => r.adopted)).toEqual([true, false, false]);
    const r1 = await db.coproResolution.findUniqueOrThrow({ where: { id: res1 } });
    // For 600, against 300, abstain 100 of 1000; quorum 50 % reached.
    expect(r1.result).toMatchObject({ forWeight: 600, againstWeight: 300, abstainWeight: 100, quorumReached: true, adopted: true });
    // Resolution 3: only 400 / 1000 lift tantièmes voted (all for): below the 50 % quorum.
    expect((await db.coproResolution.findUniqueOrThrow({ where: { id: res3 } })).result).toMatchObject({ forWeight: 400, quorumReached: false, reason: "NO_QUORUM" });
    await expect(sigmaScope(() => assemblies.castVote(coowner2.actor, { userId: coowner2.id, organizationId: sigma }, coproA, { resolutionId: res3, lotId: lot.L2, choice: "FOR" }))).rejects.toMatchObject({ code: "VOTE_CLOSED" });
    const pv = await pvRoute(new Request("http://localhost:3100/x", { headers: coowner2.headers }), { params: Promise.resolve({ id: coproA, agId }) });
    expect(pv.status).toBe(200);
    const text = await pdfText(new Uint8Array(await pv.arrayBuffer()));
    expect(text).toContain("Adoptée");
    expect(text).toContain("Approbation des comptes");
    // Not to a copropriétaire of another copropriété only.
    const outsider = await member("COOWNER", sigma, false);
    await db.coproOwner.update({ where: { id: owner.o5 }, data: { userId: null } });
    const o6 = await sigmaScope(() => setup.saveOwner(admin.actor, coproB, { name: "o6", email: "", phone: "" }));
    await db.coproOwner.update({ where: { id: o6.id }, data: { userId: outsider.id } });
    expect((await pvRoute(new Request("http://localhost:3100/x", { headers: outsider.headers }), { params: Promise.resolve({ id: coproA, agId }) })).status).toBe(404);
    await db.coproOwner.update({ where: { id: owner.o5 }, data: { userId: coowner1.id } });
  });
});

describe("transparency and isolation", () => {
  it("impayés: totals for everyone, names only for the council (or when the copropriété allows it)", async () => {
    const v2 = { userId: coowner2.id, organizationId: sigma };
    let d = await sigmaScope(() => coownerDashboard(v2, coproA));
    expect(d.arrears.names).toBeNull();
    expect(d.arrears.ownersInArrears).toBeGreaterThan(0);
    expect(JSON.stringify(d)).not.toContain("o1-");
    await db.coproOwner.update({ where: { id: owner.o2 }, data: { council: true } });
    d = await sigmaScope(() => coownerDashboard(v2, coproA));
    expect(d.arrears.names!.length).toBeGreaterThan(0);
    expect(JSON.stringify(d.arrears.names)).not.toContain("@");
    await db.copropriete.update({ where: { id: coproA }, data: { debtorNamesToCouncil: false } });
    expect((await sigmaScope(() => coownerDashboard(v2, coproA))).arrears.names).toBeNull();
    // Another copropriété (same organization) and another organization's: 404.
    await expect(sigmaScope(() => coownerDashboard(v2, coproB))).rejects.toMatchObject({ status: 404 });
    await expect(sigmaScope(() => coownerDashboard(v2, coproC))).rejects.toMatchObject({ status: 404 });
    await expect(sigmaScope(() => accounts.ownerStatement(sigma, coproC, owner.o1))).rejects.toMatchObject({ status: 404 });
  });

  it("a COOWNER account gets no back-office page, action or API, nor the owner or partner portal", async () => {
    for (const s of ADMIN_SECTIONS) expect((await checkAccess(s.roles, { headers: coowner1.headers })).ok, s.href).toBe(false);
    expect((await checkAccess(["OWNER"], { headers: coowner1.headers })).ok).toBe(false);
    expect((await checkAccess(["PARTNER"], { headers: coowner1.headers })).ok).toBe(false);
    expect((await checkAccess(["COOWNER"], { headers: coowner1.headers })).ok).toBe(true);
    as(coowner1.headers);
    await expect(requireAdminAction("/admin/syndic")).rejects.toMatchObject({ status: 403 });
    expect((await staffActions.recordPaymentAction(coproA, {}, form({ ownerId: owner.o1, amount: "1000", method: "CASH", receivedOn: daysFromNow(-1) }))).error).toBeTruthy();
    expect((await staffActions.updateTicketAction("x", {}, form({ status: "RESOLVED" }))).error).toBeTruthy();
    // And staff accounts are not copropriétaires.
    as(admin.headers);
    await expect(requireCoownerAction()).rejects.toMatchObject({ status: 403 });
    expect((await portalActions.createTicketAction(coproA, {}, form({ area: "OTHER", title: "Staff ici" }))).error).toBeTruthy();
  });

  it("another organization's associés and the database (RLS) see nothing of these copropriétés", async () => {
    await expect(runInOrganization(otherOrg, () => setup.coproStructure(otherOrg, coproA))).rejects.toMatchObject({ status: 404 });
    await expect(runInOrganization(otherOrg, () => accounts.recordPayment(otherAdmin.actor, coproA, { ownerId: owner.o1, amountCents: 1, method: "CASH", receivedOn: daysFromNow(-1), reference: "", note: "" }))).rejects.toMatchObject({ status: 404 });
    const seen = await runInOrganization(otherOrg, async () => ({
      copros: await db.copropriete.findMany({ select: { id: true } }),
      owners: await db.coproOwner.count({ where: { coproprieteId: coproA } }),
      votes: await db.coproVote.count({ where: { coproprieteId: coproA } }),
      items: await db.coproCallItem.count({ where: { lotId: lot.L1 } }),
      files: await db.coproFile.count({ where: { coproprieteId: coproB } }),
    }));
    expect(seen).toEqual({ copros: [{ id: coproC }], owners: 0, votes: 0, items: 0, files: 0 });
    // Writing into another organization's copropriété is refused by the database itself.
    await expect(runInOrganization(otherOrg, () => db.coproBuilding.create({ data: { organizationId: sigma, coproprieteId: coproA, name: "Intrus" } }))).rejects.toThrow();
    // Sigma's staff don't see copropriété C either.
    await expect(sigmaScope(() => setup.coproStructure(sigma, coproC))).rejects.toMatchObject({ status: 404 });
  });
});
