import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/generated/prisma/enums";

/**
 * V2 completion of the syndic (V2-5), through the real functions, actions and routes, with row-level security on:
 *
 * - Proxies (pouvoirs): given by a copropriétaire to another one of the same copropriété (portal) or typed by an
 *   associé (to a copropriétaire or a named person whose votes the associé records); the holder votes for the lot, the
 *   giver no longer does; never twice for a lot; the limit per holder (the copropriété's parameter) is enforced;
 *   revocable until the lot has voted; counted in the quorum and printed on the PV; journaled; isolated between
 *   copropriétés and organizations (application and database).
 * - Sale of a lot during the year: dated ownership periods; calls issued from the sale go to the buyer, a call dated
 *   before it to the seller; the year-end regularisation is split pro rata temporis and adds up exactly.
 * - Accounting export of the copropriété (CSV), separate from the organization's journal.
 * - Documents in the copropriétaire's language.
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
const { setNotifier } = await import("@/lib/notifications");
const staffActions = await import("@/app/admin/syndic/actions");
const portalActions = await import("@/app/copropriete/actions");
const { GET: pvRoute } = await import("@/app/copropriete/[id]/assemblees/[agId]/pv/route");
const { GET: exportRoute } = await import("@/app/admin/syndic/[id]/export/route");
const { GET: langRoute } = await import("@/app/copropriete/langue/route");
const { coproExportTotals } = await import("@/lib/syndic/export");
const { daysInYear } = await import("@/lib/syndic/allocation");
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
const TAG = `SV${Date.now()}`;
const sent: Notification[] = [];
const createdUsers: string[] = [];
let otherOrg: string;
let admin: Member;
let otherAdmin: Member;
let coproA: string;
let coproB: string;
let coproX: string;
let general: string;
const lot: Record<string, string> = {};
const owner: Record<string, string> = {};
const co: Record<string, Member> = {};

const inSigma = <T,>(fn: () => Promise<T>) => runInOrganization(sigma, fn);
const as = (h: Headers) => {
  ctx.headers = h;
};
function form(values: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.append(k, v);
  return f;
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

async function member(role: Role, organizationId: string): Promise<Member> {
  const twoFactor = role === "ADMIN" || role === "AGENT";
  const m = await signedInMember({ role, organizationId, twoFactor, name: `${role} ${TAG}` });
  createdUsers.push(m.user.id);
  return { id: m.user.id, headers: m.headers, actor: { user: { id: m.user.id, name: m.user.name, email: m.user.email, role, twoFactorEnabled: twoFactor }, organizationId }, v: { userId: m.user.id, organizationId } };
}

beforeAll(async () => {
  setNotifier({ name: "test", channels: ["email"], send: async (n) => (sent.push(n), { delivered: true, channel: "email" }) });
  otherOrg = (await db.organization.create({ data: { name: "Autre syndic", slug: `sv-${TAG.toLowerCase()}` } })).id;
  admin = await member("ADMIN", sigma);
  otherAdmin = await member("ADMIN", otherOrg);
  await inSigma(async () => {
    coproA = (await setup.createCopropriete(admin.actor, { name: `Résidence Pouvoirs ${TAG}`, address: "1 rue de test", city: "Marrakech", generalTotal: 1000 })).id;
    coproB = (await setup.createCopropriete(admin.actor, { name: `Résidence Voisine ${TAG}`, address: "", city: "", generalTotal: 100 })).id;
    // Five lots: 300, 250, 200, 150, 100 tantièmes; one copropriétaire each (o1 … o5), o6 owns nothing yet.
    for (const [n, t] of [["L1", 300], ["L2", 250], ["L3", 200], ["L4", 150], ["L5", 100]] as const) {
      lot[n] = (await setup.saveLot(admin.actor, coproA, { number: n, type: "APARTMENT", floor: 1, surfaceM2: 80, buildingId: null })).id;
      void t;
    }
    lot.B1 = (await setup.saveLot(admin.actor, coproB, { number: "B1", type: "APARTMENT", floor: null, surfaceM2: null, buildingId: null })).id;
    for (const o of ["o1", "o2", "o3", "o4", "o5", "o6"]) owner[o] = (await setup.saveOwner(admin.actor, coproA, { name: `Copro ${o} ${TAG}`, email: `${o}-${TAG.toLowerCase()}@test.sigma.test`, phone: "", locale: o === "o2" ? "en" : null })).id;
    owner.b1 = (await setup.saveOwner(admin.actor, coproB, { name: `Voisin ${TAG}`, email: "", phone: "" })).id;
    for (const [n, o] of [["L1", "o1"], ["L2", "o2"], ["L3", "o3"], ["L4", "o4"], ["L5", "o5"]] as const) await setup.setOwnership(admin.actor, coproA, lot[n], [{ ownerId: owner[o], shareBps: 10_000 }]);
    await setup.setOwnership(admin.actor, coproB, lot.B1, [{ ownerId: owner.b1, shareBps: 10_000 }]);
  });
  general = (await db.coproKey.findFirstOrThrow({ where: { coproprieteId: coproA, kind: "GENERAL" } })).id;
  await inSigma(async () => {
    await setup.setTantiemes(admin.actor, coproA, general, new Map([[lot.L1, 300], [lot.L2, 250], [lot.L3, 200], [lot.L4, 150], [lot.L5, 100]]));
    await setup.setTantiemes(admin.actor, coproB, (await db.coproKey.findFirstOrThrow({ where: { coproprieteId: coproB } })).id, new Map([[lot.B1, 100]]));
  });
  for (const o of ["o1", "o2", "o3", "o4", "o5", "b1"]) {
    co[o] = await member("COOWNER", sigma);
    await db.coproOwner.update({ where: { id: owner[o] }, data: { userId: co[o].id } });
  }
  coproX = (await runInOrganization(otherOrg, () => setup.createCopropriete(otherAdmin.actor, { name: `Résidence X ${TAG}`, address: "", city: "", generalTotal: 1000 }))).id;
}, 90_000);

afterAll(async () => {
  setNotifier(undefined);
  const copros = [coproA, coproB, coproX].filter(Boolean);
  await db.copropriete.deleteMany({ where: { id: { in: copros } } });
  await db.auditLog.deleteMany({ where: { OR: [{ organizationId: otherOrg }, ...copros.map((id) => ({ details: { path: ["coproprieteId"], equals: id } })), { actorId: { in: createdUsers } }] } });
  await db.user.deleteMany({ where: { OR: [{ organizationId: otherOrg }, { id: { in: createdUsers } }] } });
  await db.organization.delete({ where: { id: otherOrg } });
}, 60_000);

describe("proxies (pouvoirs)", () => {
  let agId: string;
  let res1: string;
  let res2: string;
  let agB: string;
  const proxy: Record<string, string> = {};

  it("the limit per holder is a parameter of the copropriété, labelled « à faire valider »", async () => {
    const c = await db.copropriete.findUniqueOrThrow({ where: { id: coproA } });
    expect(c.maxProxiesPerHolder).toBe(3);
    const { LEGAL_PARAMETERS, SYNDIC_DEFAULTS } = await import("@/lib/syndic/params");
    expect(LEGAL_PARAMETERS).toContain("maxProxiesPerHolder");
    expect(SYNDIC_DEFAULTS.maxProxiesPerHolder).toBe(3);
    as(admin.headers);
    const settings = { callsPerYear: "4", worksFund: "5", dueDays: "30", delays: "15, 45, 90", quorum: "50", notice: "15", absolute: "50", qualified: "66,67", double: "66,67", doubleHeadcount: "50", debtorCouncil: "on" };
    expect(await inSigma(() => staffActions.updateSettingsAction(coproA, {}, form({ ...settings, maxProxies: "2" })))).toMatchObject({ message: expect.any(String) });
    expect((await db.copropriete.findUniqueOrThrow({ where: { id: coproA } })).maxProxiesPerHolder).toBe(2);
    expect((await inSigma(() => staffActions.updateSettingsAction(coproA, {}, form({ ...settings, maxProxies: "0" })))).error).toBeTruthy();
    // The database bounds the value too.
    await expect(db.copropriete.update({ where: { id: coproA }, data: { maxProxiesPerHolder: 0 } })).rejects.toThrow();
  });

  it("an assembly is convened; the convocation follows each copropriétaire's language and mentions the proxies", async () => {
    const scheduledAt = new Date(Date.now() + 30 * 86_400_000);
    await inSigma(async () => {
      agId = (await assemblies.createAssembly(admin.actor, coproA, { title: `AG pouvoirs ${TAG}`, kind: "ORDINARY", scheduledAt, place: "Salle commune", visioUrl: "" })).id;
      res1 = (await assemblies.addResolution(admin.actor, coproA, agId, { title: "Approbation des comptes", description: "", keyId: null, majority: "SIMPLE", thresholdBps: null, headcountBps: null })).id;
      res2 = (await assemblies.addResolution(admin.actor, coproA, agId, { title: "Ravalement", description: "", keyId: null, majority: "DOUBLE", thresholdBps: null, headcountBps: null })).id;
      // A copropriétaire can't give a proxy before the convocation (they don't see a draft); an associé may record one.
      await expect(assemblies.giveProxy(co.o5.actor, co.o5.v, coproA, agId, { lotId: lot.L5, holderId: owner.o1 })).rejects.toMatchObject({ code: "VOTE_CLOSED" });
      const before = sent.length;
      await assemblies.conveneAssembly(admin.actor, coproA, agId, { voteOpensAt: new Date(Date.now() - 60_000), voteClosesAt: scheduledAt });
      const mails = sent.slice(before).filter((n) => n.kind === "syndic-convocation");
      expect(mails).toHaveLength(6);
      const fr = mails.find((n) => n.to.email?.startsWith("o1-"))!;
      const en = mails.find((n) => n.to.email?.startsWith("o2-"))!;
      expect(fr.subject).toContain("convocation —");
      expect(en.subject).toContain("notice of meeting —");
      expect(en.text).toContain("you are invited to the general meeting");
      expect(en.attachments![0].name).toBe("notice-of-meeting.pdf");
      const frPdf = pdfText(fr.attachments![0].bytes);
      expect(frPdf).toMatch(/pouvoirs de 2 copropriétaires au plus/);
      const enPdf = pdfText(en.attachments![0].bytes);
      expect(enPdf).toContain("Notice of the ordinary general meeting");
      expect(enPdf).toMatch(/at most 2 co-owners/);
      agB = (await assemblies.createAssembly(admin.actor, coproB, { title: `AG voisine ${TAG}`, kind: "ORDINARY", scheduledAt, place: "Hall", visioUrl: "" })).id;
      await assemblies.addResolution(admin.actor, coproB, agB, { title: "Comptes", description: "", keyId: null, majority: "SIMPLE", thresholdBps: null, headcountBps: null });
      await assemblies.conveneAssembly(admin.actor, coproB, agB, { voteOpensAt: new Date(Date.now() - 60_000), voteClosesAt: scheduledAt });
    });
  });

  it("the account's portal language wins over the one typed by the team", async () => {
    // o3 picks Spanish in their portal: remembered on the account, used for the documents sent to them.
    const res = await langRoute(new Request("http://localhost:3100/copropriete/langue?l=es&retour=/copropriete", { headers: co.o3.headers }));
    expect(res.status).toBe(303);
    expect((await db.user.findUniqueOrThrow({ where: { id: co.o3.id } })).portalLocale).toBe("es");
    const view = await inSigma(() => accounts.coproAccounts(sigma, coproA));
    expect(view.owners.find((o) => o.ownerId === owner.o3)!.locale).toBe("es");
    expect(view.owners.find((o) => o.ownerId === owner.o2)!.locale).toBe("en");
    expect(view.owners.find((o) => o.ownerId === owner.o1)!.locale).toBe("fr");
    // Not signed in, or an unknown language: nothing changes.
    await langRoute(new Request("http://localhost:3100/copropriete/langue?l=de&retour=/copropriete", { headers: co.o3.headers }));
    await langRoute(new Request("http://localhost:3100/copropriete/langue?l=en&retour=/copropriete"));
    expect((await db.user.findUniqueOrThrow({ where: { id: co.o3.id } })).portalLocale).toBe("es");
  });

  it("a copropriétaire gives a proxy for their lot to another copropriétaire of the same copropriété only", async () => {
    await inSigma(async () => {
      // To oneself, to a copropriétaire of another copropriété, for someone else's lot: refused.
      await expect(assemblies.giveProxy(co.o2.actor, co.o2.v, coproA, agId, { lotId: lot.L2, holderId: owner.o2 })).rejects.toMatchObject({ code: "INVALID_FIELD" });
      await expect(assemblies.giveProxy(co.o2.actor, co.o2.v, coproA, agId, { lotId: lot.L2, holderId: owner.b1 })).rejects.toMatchObject({ status: 404 });
      await expect(assemblies.giveProxy(co.o2.actor, co.o2.v, coproA, agId, { lotId: lot.L3, holderId: owner.o1 })).rejects.toMatchObject({ status: 404 });
      // A copropriétaire of copropriété B has nothing to do with A's assembly.
      await expect(assemblies.giveProxy(co.b1.actor, co.b1.v, coproA, agId, { lotId: lot.L2, holderId: owner.o1 })).rejects.toMatchObject({ status: 404 });
      // Nor can A's assembly be used through B.
      await expect(assemblies.giveProxy(co.b1.actor, co.b1.v, coproB, agId, { lotId: lot.B1, holderId: owner.b1 })).rejects.toMatchObject({ status: 404 });
    });
    // o2 → o1, through the portal action.
    as(co.o2.headers);
    expect(await portalActions.giveProxyAction(coproA, agId, lot.L2, {}, form({ holderId: owner.o1 }))).toMatchObject({ message: expect.any(String) });
    proxy.L2 = (await db.coproProxy.findFirstOrThrow({ where: { assemblyId: agId, lotId: lot.L2, revokedAt: null } })).id;
    // One active proxy per lot.
    expect((await portalActions.giveProxyAction(coproA, agId, lot.L2, {}, form({ holderId: owner.o3 }))).error).toBeTruthy();
    await expect(inSigma(() => assemblies.giveProxy(co.o2.actor, co.o2.v, coproA, agId, { lotId: lot.L2, holderId: owner.o3 }))).rejects.toMatchObject({ code: "PROXY_EXISTS" });
    expect(await db.auditLog.count({ where: { action: "syndic.proxy_given", targetId: proxy.L2, actorId: co.o2.id } })).toBe(1);
  });

  it("the limit of proxies per holder is enforced (2 copropriétaires for one holder here)", async () => {
    await inSigma(async () => {
      proxy.L3 = (await assemblies.giveProxy(co.o3.actor, co.o3.v, coproA, agId, { lotId: lot.L3, holderId: owner.o1 })).id;
      // A third giver for the same holder is refused, whoever asks (portal or associé).
      await expect(assemblies.giveProxy(co.o4.actor, co.o4.v, coproA, agId, { lotId: lot.L4, holderId: owner.o1 })).rejects.toMatchObject({ code: "PROXY_LIMIT" });
      await expect(assemblies.giveProxyAsStaff(admin.actor, coproA, agId, { lotId: lot.L4, giverId: owner.o4, holderId: owner.o1, holderName: null })).rejects.toMatchObject({ code: "PROXY_LIMIT" });
    });
    as(co.o4.headers);
    expect((await portalActions.giveProxyAction(coproA, agId, lot.L4, {}, form({ holderId: owner.o1 }))).error).toBeTruthy();
    expect(await db.coproProxy.count({ where: { assemblyId: agId, holderId: owner.o1, revokedAt: null } })).toBe(2);
    // A named person (not a copropriétaire) is typed by an associé, with the same limit per name.
    as(admin.headers);
    expect(await inSigma(() => staffActions.addProxyAction(coproA, agId, {}, form({ giver: `${lot.L4}:${owner.o4}`, holderId: "", holderName: "Maître  Karim Bennani" })))).toMatchObject({ message: expect.any(String) });
    proxy.L4 = (await db.coproProxy.findFirstOrThrow({ where: { assemblyId: agId, lotId: lot.L4, revokedAt: null } })).id;
    expect((await inSigma(() => staffActions.addProxyAction(coproA, agId, {}, form({ giver: `${lot.L4}:${owner.o4}`, holderId: "", holderName: "" })))).error).toBeTruthy();
    // The giver must own the lot (an associé can't record o5's proxy for o4's lot).
    await expect(inSigma(() => assemblies.giveProxyAsStaff(admin.actor, coproA, agId, { lotId: lot.L4, giverId: owner.o5, holderId: null, holderName: "Quelqu'un" }))).rejects.toMatchObject({ status: 404 });
    // The holder's name is not journaled (personal data of someone who is not a member).
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "syndic.proxy_given", targetId: proxy.L4 } });
    expect(JSON.stringify(audit.details)).not.toContain("Karim");
    expect(audit.details).toMatchObject({ namedHolder: true, byStaff: true });
  });

  it("the holder votes for the lot; the giver and everyone else are refused; never twice for a lot", async () => {
    await inSigma(async () => {
      // o2 gave a proxy for L2: they no longer vote for it themselves.
      await expect(assemblies.castVote(co.o2.actor, co.o2.v, coproA, { resolutionId: res1, lotId: lot.L2, choice: "AGAINST" })).rejects.toMatchObject({ code: "PROXY_GIVEN" });
      // Someone who is neither the owner nor the holder: « introuvable ».
      await expect(assemblies.castVote(co.o5.actor, co.o5.v, coproA, { resolutionId: res1, lotId: lot.L2, choice: "FOR" })).rejects.toMatchObject({ status: 404 });
      // The holder (o1) votes for their own lot and for the two lots they hold a proxy for.
      await assemblies.castVote(co.o1.actor, co.o1.v, coproA, { resolutionId: res1, lotId: lot.L1, choice: "FOR" });
      await assemblies.castVote(co.o1.actor, co.o1.v, coproA, { resolutionId: res1, lotId: lot.L2, choice: "FOR" });
      await assemblies.castVote(co.o1.actor, co.o1.v, coproA, { resolutionId: res1, lotId: lot.L3, choice: "AGAINST" });
      // Never twice for a lot: neither the holder again, nor the giver.
      await expect(assemblies.castVote(co.o1.actor, co.o1.v, coproA, { resolutionId: res1, lotId: lot.L2, choice: "AGAINST" })).rejects.toMatchObject({ code: "ALREADY_VOTED" });
      await expect(assemblies.castVote(co.o2.actor, co.o2.v, coproA, { resolutionId: res1, lotId: lot.L2, choice: "AGAINST" })).rejects.toMatchObject({ code: "PROXY_GIVEN" });
    });
    const votes = await db.coproVote.findMany({ where: { resolutionId: res1 }, orderBy: { weight: "desc" } });
    expect(votes.map((v) => [v.lotId, v.ownerId, v.voterId, v.proxyId, v.weight])).toEqual([
      [lot.L1, owner.o1, co.o1.id, null, 300],
      // The vote is the giver's (ownerId), cast by the holder's account, under the proxy.
      [lot.L2, owner.o2, co.o1.id, proxy.L2, 250],
      [lot.L3, owner.o3, co.o1.id, proxy.L3, 200],
    ]);
    // The database refuses a vote of the owner while a proxy is active, and a vote under someone else's proxy.
    const base = { organizationId: sigma, coproprieteId: coproA, resolutionId: res2, voterId: co.o2.id, choice: "FOR" as const, weight: 250, castAt: new Date() };
    await expect(inSigma(() => db.coproVote.create({ data: { ...base, lotId: lot.L2, ownerId: owner.o2 } }))).rejects.toThrow(/proxy/);
    await expect(inSigma(() => db.coproVote.create({ data: { ...base, lotId: lot.L2, ownerId: owner.o2, proxyId: proxy.L3 } }))).rejects.toThrow(/proxy/);
    await expect(inSigma(() => db.coproVote.create({ data: { ...base, lotId: lot.L5, ownerId: owner.o5, weight: 100, proxyId: proxy.L2 } }))).rejects.toThrow(/proxy/);
    // Through the portal action: the holder votes for a held lot on the second resolution.
    as(co.o1.headers);
    expect(await portalActions.voteAction(coproA, res2, lot.L2, {}, form({ choice: "FOR" }))).toMatchObject({ message: expect.any(String) });
    expect((await portalActions.voteAction(coproA, res2, lot.L2, {}, form({ choice: "AGAINST" }))).error).toBeTruthy();
    expect(await db.auditLog.count({ where: { action: "syndic.vote_cast", details: { path: ["proxyId"], equals: proxy.L2 } } })).toBe(2);
  });

  it("what each copropriétaire sees: lots given, lots held, never a running tally", async () => {
    const giver = await inSigma(() => assemblies.coownerAssembly(co.o2.v, coproA, agId));
    expect(giver!.myLots).toEqual([{ lotId: lot.L2, number: "L2", voted: true, proxy: { id: proxy.L2, holderName: `Copro o1 ${TAG}`, mine: true, revocable: false } }]);
    expect(giver!.resolutions[0].lots).toEqual([{ lotId: lot.L2, number: "L2", weight: 250, choice: "FOR", byOther: true, proxyTo: `Copro o1 ${TAG}`, proxyFrom: null }]);
    expect(giver!.resolutions[0].result).toBeNull();
    // Names only of the other copropriétaires (to choose a holder): no contact details.
    expect(giver!.holders.map((h) => Object.keys(h).sort())).toEqual(Array.from({ length: 5 }, () => ["id", "name"]));
    expect(giver!.maxProxiesPerHolder).toBe(2);
    const holder = await inSigma(() => assemblies.coownerAssembly(co.o1.v, coproA, agId));
    expect(holder!.resolutions[0].lots.map((l) => [l.number, l.proxyFrom, l.choice])).toEqual([
      ["L1", null, "FOR"],
      ["L2", `Copro o2 ${TAG}`, "FOR"],
      ["L3", `Copro o3 ${TAG}`, "AGAINST"],
    ]);
    // o5 neither gave nor holds anything.
    const other = await inSigma(() => assemblies.coownerAssembly(co.o5.v, coproA, agId));
    expect(other!.myLots).toEqual([{ lotId: lot.L5, number: "L5", voted: false, proxy: null }]);
    expect(other!.resolutions[0].lots).toHaveLength(1);
  });

  it("revocable until the lot has voted; a named holder's votes are recorded by an associé", async () => {
    // L2's holder has voted: the proxy can't be revoked any more, by the giver or by an associé.
    await expect(inSigma(() => assemblies.revokeProxy(co.o2.actor, co.o2.v, coproA, proxy.L2))).rejects.toMatchObject({ code: "ALREADY_VOTED" });
    await expect(inSigma(() => assemblies.revokeProxyAsStaff(admin.actor, coproA, proxy.L2))).rejects.toMatchObject({ code: "ALREADY_VOTED" });
    // Only the giver revokes from the portal: the holder, or another copropriétaire, can't.
    await expect(inSigma(() => assemblies.revokeProxy(co.o1.actor, co.o1.v, coproA, proxy.L4))).rejects.toMatchObject({ status: 404 });
    // o5 gives a proxy to o4, then revokes it and votes themselves.
    as(co.o5.headers);
    expect(await portalActions.giveProxyAction(coproA, agId, lot.L5, {}, form({ holderId: owner.o4 }))).toMatchObject({ message: expect.any(String) });
    const p5 = await db.coproProxy.findFirstOrThrow({ where: { assemblyId: agId, lotId: lot.L5, revokedAt: null } });
    await expect(inSigma(() => assemblies.castVote(co.o5.actor, co.o5.v, coproA, { resolutionId: res1, lotId: lot.L5, choice: "FOR" }))).rejects.toMatchObject({ code: "PROXY_GIVEN" });
    expect(await portalActions.revokeProxyAction(coproA, agId, p5.id, {})).toMatchObject({ message: expect.any(String) });
    expect((await portalActions.revokeProxyAction(coproA, agId, p5.id, {})).error).toBeTruthy();
    const revoked = await db.coproProxy.findUniqueOrThrow({ where: { id: p5.id } });
    expect(revoked.revokedAt).not.toBeNull();
    expect(revoked.revokedById).toBe(co.o5.id);
    expect(await db.auditLog.count({ where: { action: "syndic.proxy_revoked", targetId: p5.id } })).toBe(1);
    // The former holder can't vote for the lot any more; the owner can.
    await expect(inSigma(() => assemblies.castVote(co.o4.actor, co.o4.v, coproA, { resolutionId: res1, lotId: lot.L5, choice: "AGAINST" }))).rejects.toMatchObject({ status: 404 });
    await inSigma(() => assemblies.castVote(co.o5.actor, co.o5.v, coproA, { resolutionId: res1, lotId: lot.L5, choice: "ABSTAIN" }));
    // Once the lot has voted, it can no longer give a proxy.
    await expect(inSigma(() => assemblies.giveProxy(co.o5.actor, co.o5.v, coproA, agId, { lotId: lot.L5, holderId: owner.o4 }))).rejects.toMatchObject({ code: "ALREADY_VOTED" });
    // A proxy is only revoked, never moved (database).
    await expect(inSigma(() => db.coproProxy.update({ where: { id: proxy.L3 }, data: { holderId: owner.o5 } }))).rejects.toThrow(/revoked, never changed/);
    // The named holder of L4's proxy: the associé records the vote; a copropriétaire holder votes themselves.
    as(admin.headers);
    expect(await inSigma(() => staffActions.proxyVoteAction(coproA, agId, proxy.L4, {}, form({ resolutionId: res1, choice: "AGAINST" })))).toMatchObject({ message: expect.any(String) });
    expect((await inSigma(() => staffActions.proxyVoteAction(coproA, agId, proxy.L4, {}, form({ resolutionId: res1, choice: "FOR" })))).error).toBeTruthy();
    await expect(inSigma(() => assemblies.castProxyVoteAsStaff(admin.actor, coproA, { proxyId: proxy.L3, resolutionId: res2, choice: "FOR" }))).rejects.toMatchObject({ code: "PROXY_HOLDER_VOTES" });
    const v4 = await db.coproVote.findFirstOrThrow({ where: { resolutionId: res1, lotId: lot.L4 } });
    expect(v4).toMatchObject({ ownerId: owner.o4, voterId: admin.id, proxyId: proxy.L4, weight: 150, choice: "AGAINST" });
    // The giver of L4's proxy can't vote for the lot from the portal either.
    await expect(inSigma(() => assemblies.castVote(co.o4.actor, co.o4.v, coproA, { resolutionId: res2, lotId: lot.L4, choice: "FOR" }))).rejects.toMatchObject({ code: "PROXY_GIVEN" });
  });

  it("the associés see the proxies and the live participation; proxies count in the quorum", async () => {
    const a = await inSigma(() => assemblies.staffAssembly(sigma, coproA, agId));
    expect(a!.proxies.map((p) => [p.lotNumber, p.holderName, p.external, p.votes])).toEqual([
      ["L2", `Copro o1 ${TAG}`, false, 2],
      ["L3", `Copro o1 ${TAG}`, false, 1],
      ["L4", "Maître  Karim Bennani".replace(/\s+/g, " "), true, 1],
    ].map(([l, h, e, n]) => [l, l === "L4" ? "Maître  Karim Bennani" : h, e, n]));
    // Resolution 1: L1 300 for, L2 250 for (proxy), L3 200 against (proxy), L4 150 against (proxy), L5 100 abstain.
    expect(a!.resolutions[0].live).toMatchObject({ forWeight: 550, againstWeight: 350, abstainWeight: 100, votedWeight: 1000, lotsVoted: 5, proxyLots: 3, proxyWeight: 600, quorumReached: true });
    // Resolution 2: only L2 voted (250, by proxy): 25 % < the 50 % quorum — it would not be without the proxy either,
    // but the proxy's tantièmes are in what voted.
    expect(a!.resolutions[1].live).toMatchObject({ votedWeight: 250, proxyWeight: 250, quorumReached: false });
  });

  it("closing freezes the results with the proxies; the PV lists them; nothing changes afterwards", async () => {
    // Without the proxies of L2, L3 and L4 only 400 / 1000 would have voted on resolution 1: no quorum.
    const res = await inSigma(() => assemblies.closeAssembly(admin.actor, coproA, agId));
    expect(res.map((r) => r.adopted)).toEqual([true, false]);
    const r1 = await db.coproResolution.findUniqueOrThrow({ where: { id: res1 } });
    expect(r1.result).toMatchObject({ forWeight: 550, againstWeight: 350, abstainWeight: 100, votedWeight: 1000, quorumReached: true, adopted: true, proxyLots: 3, proxyWeight: 600 });
    expect((await db.coproResolution.findUniqueOrThrow({ where: { id: res2 } })).result).toMatchObject({ reason: "NO_QUORUM", proxyLots: 1, proxyWeight: 250, forOwners: 1 });
    const pv = await pvRoute(new Request("http://localhost:3100/x", { headers: co.o5.headers }), { params: Promise.resolve({ id: coproA, agId }) });
    expect(pv.status).toBe(200);
    const text = pdfText(new Uint8Array(await pv.arrayBuffer()));
    expect(text).toContain("Pouvoirs");
    expect(text).toContain(`Lot L2 : Copro o2 ${TAG} a donné pouvoir à Copro o1 ${TAG}`);
    expect(text).toContain("Maître Karim Bennani");
    expect(text).toMatch(/Dont par pouvoir : 3 lot\(s\), 600 tantièmes\./);
    // The revoked proxy of L5 is not on the PV.
    expect(text).not.toMatch(/Lot L5 :/);
    // Closed: no proxy given or revoked any more (application and database).
    await expect(inSigma(() => assemblies.revokeProxyAsStaff(admin.actor, coproA, proxy.L4))).rejects.toMatchObject({ code: "ASSEMBLY_CLOSED" });
    await expect(inSigma(() => assemblies.giveProxyAsStaff(admin.actor, coproA, agId, { lotId: lot.L1, giverId: owner.o1, holderId: owner.o5, holderName: null }))).rejects.toMatchObject({ code: "VOTE_CLOSED" });
    await expect(inSigma(() => db.coproProxy.create({ data: { organizationId: sigma, coproprieteId: coproA, assemblyId: agId, lotId: lot.L1, giverId: owner.o1, holderId: owner.o5 } }))).rejects.toThrow(/closed/);
  });

  it("isolation: another copropriété, another organization, the database alone (RLS)", async () => {
    // The proxy of an assembly of A is « introuvable » through B, and for another organization's associés.
    await expect(inSigma(() => assemblies.revokeProxyAsStaff(admin.actor, coproB, proxy.L3))).rejects.toMatchObject({ status: 404 });
    await expect(runInOrganization(otherOrg, () => assemblies.revokeProxyAsStaff(otherAdmin.actor, coproA, proxy.L3))).rejects.toMatchObject({ status: 404 });
    await expect(runInOrganization(otherOrg, () => assemblies.giveProxyAsStaff(otherAdmin.actor, coproA, agId, { lotId: lot.L1, giverId: owner.o1, holderId: null, holderName: "Intrus" }))).rejects.toMatchObject({ status: 404 });
    expect(await runInOrganization(otherOrg, () => db.coproProxy.count())).toBe(0);
    expect(await runInOrganization(otherOrg, () => db.coproOwnershipPeriod.count())).toBe(0);
    // A proxy naming a lot or a copropriétaire of another copropriété is refused by the database itself.
    await expect(inSigma(() => db.coproProxy.create({ data: { organizationId: sigma, coproprieteId: coproB, assemblyId: agB, lotId: lot.L1, giverId: owner.b1, holderName: "X Y" } }))).rejects.toThrow();
    await expect(inSigma(() => db.coproProxy.create({ data: { organizationId: sigma, coproprieteId: coproB, assemblyId: agId, lotId: lot.B1, giverId: owner.b1, holderName: "X Y" } }))).rejects.toThrow(/another copropriété/);
    await expect(runInOrganization(otherOrg, () => db.coproProxy.create({ data: { organizationId: sigma, coproprieteId: coproB, assemblyId: agB, lotId: lot.B1, giverId: owner.b1, holderName: "X Y" } }))).rejects.toThrow();
    // B's copropriétaire sees B's assembly without anything of A.
    const b = await inSigma(() => assemblies.coownerAssembly(co.b1.v, coproB, agB));
    expect(b!.holders).toEqual([]);
    expect(b!.myLots).toEqual([{ lotId: lot.B1, number: "B1", voted: false, proxy: null }]);
    expect(await inSigma(() => assemblies.coownerAssembly(co.b1.v, coproB, agId))).toBeNull();
  });
});

describe("sale of a lot during the year and accounting export", () => {
  const YEAR = new Date().getUTCFullYear() - 1;
  let budgetId: string;
  let saleDate: string;

  it("a recorded sale dates the change: history kept, the buyer owns the lot from that day", async () => {
    saleDate = `${YEAR}-07-01`;
    await inSigma(async () => {
      budgetId = (await accounts.createBudget(admin.actor, coproA, YEAR, false)).id;
      await accounts.addBudgetLine(admin.actor, coproA, budgetId, { category: "CLEANING", label: "Nettoyage", keyId: general, amountCents: 1_000_000 });
      await accounts.adoptBudget(admin.actor, coproA, budgetId);
      // Q1 and Q2 before the sale: lot L1 is o1's.
      await accounts.issueProvisionalCall(admin.actor, coproA, budgetId, 1, `${YEAR}-01-01`);
      await accounts.issueProvisionalCall(admin.actor, coproA, budgetId, 2, `${YEAR}-04-01`);
      // A sale in the future, or shares not making 100 %, is refused.
      await expect(setup.recordSale(admin.actor, coproA, lot.L1, { date: iso(new Date(Date.now() + 5 * 86_400_000)), owners: [{ ownerId: owner.o6, shareBps: 10_000 }] })).rejects.toMatchObject({ code: "INVALID_DATE" });
      await expect(setup.recordSale(admin.actor, coproA, lot.L1, { date: saleDate, owners: [{ ownerId: owner.o6, shareBps: 9_000 }] })).rejects.toMatchObject({ code: "INVALID_SHARES" });
      await expect(setup.recordSale(admin.actor, coproA, lot.L1, { date: saleDate, owners: [{ ownerId: owner.b1, shareBps: 10_000 }] })).rejects.toMatchObject({ status: 404 });
    });
    as(admin.headers);
    expect(await inSigma(() => staffActions.recordSaleAction(coproA, lot.L1, {}, form({ date: saleDate, owner_0: owner.o6, share_0: "100" })))).toMatchObject({ message: expect.any(String) });
    expect(await db.coproOwnership.findMany({ where: { lotId: lot.L1 }, select: { ownerId: true, shareBps: true, since: true } })).toEqual([{ ownerId: owner.o6, shareBps: 10_000, since: new Date(`${saleDate}T00:00:00Z`) }]);
    expect(await db.coproOwnershipPeriod.findMany({ where: { lotId: lot.L1 }, select: { ownerId: true, shareBps: true, startDate: true, endDate: true } })).toEqual([{ ownerId: owner.o1, shareBps: 10_000, startDate: null, endDate: new Date(`${YEAR}-06-30T00:00:00Z`) }]);
    expect(await db.auditLog.count({ where: { action: "syndic.lot_sold", targetId: lot.L1 } })).toBe(1);
    // A second sale must follow the first; a correction of the shares keeps the date of acquisition.
    await expect(inSigma(() => setup.recordSale(admin.actor, coproA, lot.L1, { date: saleDate, owners: [{ ownerId: owner.o1, shareBps: 10_000 }] }))).rejects.toMatchObject({ code: "INVALID_DATE" });
    await inSigma(() => setup.setOwnership(admin.actor, coproA, lot.L1, [{ ownerId: owner.o6, shareBps: 10_000 }]));
    expect((await db.coproOwnership.findFirstOrThrow({ where: { lotId: lot.L1 } })).since).toEqual(new Date(`${saleDate}T00:00:00Z`));
    const s = await inSigma(() => setup.coproStructure(sigma, coproA));
    expect(s.lots.find((l) => l.id === lot.L1)).toMatchObject({ since: saleDate, history: [{ name: `Copro o1 ${TAG}`, shareBps: 10_000, start: null, end: `${YEAR}-06-30` }] });
  });

  it("calls issued from the sale go to the buyer; a call dated before it still goes to the seller", async () => {
    await inSigma(async () => {
      const q3 = await accounts.issueProvisionalCall(admin.actor, coproA, budgetId, 3, saleDate);
      const q4 = await accounts.issueProvisionalCall(admin.actor, coproA, budgetId, 4, `${YEAR}-10-01`);
      for (const id of [q3.id, q4.id]) {
        const items = await db.coproCallItem.findMany({ where: { callId: id, lotId: lot.L1 } });
        expect(items.map((i) => i.ownerId)).toEqual([owner.o6]);
      }
      // An exceptional call dated the day before the sale: the seller's.
      const before = await accounts.issueExceptionalCall(admin.actor, coproA, { label: "Travaux votés en juin", keyId: general, amountCents: 100_000, issueDate: `${YEAR}-06-30` });
      expect((await db.coproCallItem.findMany({ where: { callId: before.id, lotId: lot.L1 } })).map((i) => [i.ownerId, i.amountCents])).toEqual([[owner.o1, 30_000]]);
      const after = await accounts.issueExceptionalCall(admin.actor, coproA, { label: "Travaux votés en juillet", keyId: general, amountCents: 100_000, issueDate: saleDate });
      expect((await db.coproCallItem.findMany({ where: { callId: after.id, lotId: lot.L1 } })).map((i) => [i.ownerId, i.amountCents])).toEqual([[owner.o6, 30_000]]);
    });
    // The seller keeps their account (what they were called before the sale), the buyer has theirs.
    const provisional = await db.coproCallItem.findMany({ where: { lotId: lot.L1, call: { budgetId, kind: "PROVISIONAL" } }, select: { ownerId: true, budgetCents: true } });
    expect(sum(provisional.filter((i) => i.ownerId === owner.o1).map((i) => i.budgetCents))).toBe(150_000);
    expect(sum(provisional.filter((i) => i.ownerId === owner.o6).map((i) => i.budgetCents))).toBe(150_000);
  });

  it("the year-end regularisation is split pro rata temporis between seller and buyer, exactly", async () => {
    const r = await inSigma(async () => {
      await accounts.addInvoice(admin.actor, coproA, { supplier: "Nettoyage test", number: "N-1", invoiceDate: `${YEAR}-03-10`, amountCents: 700_001, category: "CLEANING", budgetLineId: null, description: "Contrat annuel" }, null);
      await accounts.addInvoice(admin.actor, coproA, { supplier: "Jardin; test", number: "J-2", invoiceDate: `${YEAR}-09-10`, amountCents: 500_000, category: "GARDEN", budgetLineId: null, description: "" }, null);
      return accounts.closeYear(admin.actor, coproA, budgetId);
    });
    // Actual 1 200 001, provisions 1 000 000.
    expect(r.totalCents).toBe(200_001);
    const reg = await db.coproCall.findUniqueOrThrow({ where: { id: r.id }, include: { items: true } });
    expect(sum(reg.items.map((i) => i.amountCents))).toBe(200_001);
    // Lot L1 (300 / 1000): actual share 360 001 (1 200 001 × 0,3 = 360 000,3: the largest remainder takes the centime), split by days.
    const total = daysInYear(YEAR);
    const sellerDays = total - 184;
    const sellerActual = Math.floor((360_001 * sellerDays) / total);
    const l1 = reg.items.filter((i) => i.lotId === lot.L1);
    const seller = l1.find((i) => i.ownerId === owner.o1)!;
    const buyer = l1.find((i) => i.ownerId === owner.o6)!;
    expect(seller.amountCents + buyer.amountCents).toBe(360_001 - 300_000);
    // Each one bears their days and gets back the provisions they were called (150 000 each).
    expect([sellerActual - 150_000, sellerActual + 1 - 150_000]).toContain(seller.amountCents);
    expect(seller.amountCents).toBeLessThan(buyer.amountCents);
    expect(buyer.amountCents).toBe(60_001 - seller.amountCents);
    // The other lots: their only owner bears the whole year, as before.
    expect(reg.items.filter((i) => i.lotId === lot.L2).map((i) => [i.ownerId, i.amountCents])).toEqual([[owner.o2, 300_000 - 250_000]]);
  });

  it("the accounting export of the copropriété: calls by lot, owner and key, payments, invoices; separate from the organization's", async () => {
    const entriesBefore = await db.financialEntry.count();
    await inSigma(async () => {
      await accounts.recordPayment(admin.actor, coproA, { ownerId: owner.o2, amountCents: 62_500, method: "TRANSFER", receivedOn: `${YEAR}-02-01`, reference: "VIR-77", note: "T1" });
      const p = await accounts.recordPayment(admin.actor, coproA, { ownerId: owner.o3, amountCents: 10_000, method: "CASH", receivedOn: `${YEAR}-02-02`, reference: "", note: "" });
      await accounts.cancelPayment(admin.actor, coproA, p.id, "Erreur de saisie");
    });
    const res = await exportRoute(new Request(`http://localhost:3100/admin/syndic/${coproA}/export?annee=${YEAR}`, { headers: admin.headers }), { params: Promise.resolve({ id: coproA }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toContain(`copropriete-comptes_${YEAR}.csv`);
    // (Response.text() drops the byte order mark: read the bytes.)
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const csv = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).trim().split("\r\n");
    expect(lines[0]).toBe("Exercice;Journal;Date;Type;Libellé;Catégorie;Clé de répartition;Lot;Copropriétaire;Fournisseur;Référence;Montant (MAD);Annulé le;Payé le");
    expect(lines.every((l, i) => i === 0 || l.startsWith(`${YEAR};`))).toBe(true);
    // The seller and the buyer of L1 each have their lines; the regularisation issued this year belongs to the fiscal year.
    expect(lines.filter((l) => l.includes(";L1;") && l.includes(`Copro o1 ${TAG}`)).length).toBeGreaterThan(0);
    expect(lines.filter((l) => l.includes(";L1;") && l.includes(`Copro o6 ${TAG}`)).length).toBeGreaterThan(0);
    expect(lines.some((l) => l.includes(";Régularisation;"))).toBe(true);
    expect(lines.some((l) => l.includes(";Fonds de travaux;"))).toBe(true);
    expect(lines.some((l) => l.includes('"Jardin; test"') && l.includes(";Jardins;") && l.includes(";5000,00;"))).toBe(true);
    expect(lines.some((l) => l.includes(";Encaissements;") && l.includes(";VIR-77;625,00;"))).toBe(true);
    // The machine variant adds up exactly to the database, journal by journal.
    const { rows } = await inSigma(() => accounts.exportCoproAccounts(admin.actor, coproA, YEAR));
    const t = coproExportTotals(rows);
    const calls = await db.coproCall.findMany({ where: { coproprieteId: coproA, OR: [{ budget: { year: YEAR } }, { budgetId: null, issueDate: { gte: new Date(`${YEAR}-01-01T00:00:00Z`), lte: new Date(`${YEAR}-12-31T00:00:00Z`) } }] }, select: { totalCents: true } });
    expect(t.calledCents).toBe(sum(calls.map((c) => c.totalCents)));
    expect(t.calledCents).toBe(1_000_000 + 50_000 + 200_000 + 200_001);
    expect(t.receivedCents).toBe(62_500);
    expect(t.invoicedCents).toBe(1_200_001);
    expect(t.byCategory).toEqual({ CLEANING: 700_001, GARDEN: 500_000 });
    const machine = await exportRoute(new Request(`http://localhost:3100/admin/syndic/${coproA}/export?annee=${YEAR}&format=machine`, { headers: admin.headers }), { params: Promise.resolve({ id: coproA }) });
    const m = (await machine.text()).trim().split("\r\n");
    expect(m[0].split(",")).toContain("amount_cents");
    expect(m).toHaveLength(rows.length + 1);
    expect(sum(m.slice(1).filter((l) => l.includes(",INVOICE,")).map((l) => Number(l.split(",").at(-4))))).toBe(1_200_001);
    // Journaled; nothing written to, nor read from, the organization's own journal.
    expect(await db.auditLog.count({ where: { action: "syndic.accounts_exported", targetId: coproA } })).toBe(3);
    expect(await db.financialEntry.count()).toBe(entriesBefore);
    // Another year is empty (the header only); a bad year is refused.
    const empty = await exportRoute(new Request(`http://localhost:3100/admin/syndic/${coproA}/export?annee=2001`, { headers: admin.headers }), { params: Promise.resolve({ id: coproA }) });
    expect((await empty.text()).trim().split("\r\n")).toHaveLength(1);
    expect((await exportRoute(new Request(`http://localhost:3100/admin/syndic/${coproA}/export?annee=abc`, { headers: admin.headers }), { params: Promise.resolve({ id: coproA }) })).status).toBe(400);
  });

  it("the export is the associés' of the copropriété's organization only", async () => {
    const other = await exportRoute(new Request(`http://localhost:3100/admin/syndic/${coproA}/export?annee=${YEAR}`, { headers: otherAdmin.headers }), { params: Promise.resolve({ id: coproA }) });
    expect(other.status).toBe(404);
    const coowner = await exportRoute(new Request(`http://localhost:3100/admin/syndic/${coproA}/export?annee=${YEAR}`, { headers: co.o1.headers }), { params: Promise.resolve({ id: coproA }) });
    expect([401, 403, 404]).toContain(coowner.status);
    const anonymous = await exportRoute(new Request(`http://localhost:3100/admin/syndic/${coproA}/export?annee=${YEAR}`), { params: Promise.resolve({ id: coproA }) });
    expect([401, 403, 404]).toContain(anonymous.status);
    await expect(runInOrganization(otherOrg, () => accounts.exportCoproAccounts(otherAdmin.actor, coproA, YEAR))).rejects.toMatchObject({ status: 404 });
    // The organization's own export never contains a line of the copropriété.
    const { exportJournal } = await import("@/lib/server/finance/ledger");
    const journal = await inSigma(() => exportJournal(admin.actor, { from: `${YEAR}-01`, to: `${YEAR}-12` }, "machine"));
    expect(journal.some((r) => r.description.includes(TAG))).toBe(false);
  });

  it("reminders and call notices follow the copropriétaire's language", async () => {
    const before = sent.length;
    await inSigma(() => accounts.issueExceptionalCall(admin.actor, coproA, { label: "Appel de test", keyId: general, amountCents: 10_000 }));
    const mails = sent.slice(before).filter((n) => n.kind === "syndic-call");
    expect(mails.find((n) => n.to.email?.startsWith("o2-"))!.subject).toContain("call for charges Appel de test");
    expect(mails.find((n) => n.to.email?.startsWith("o3-"))!.subject).toContain("derrama de gastos Appel de test");
    expect(mails.find((n) => n.to.email?.startsWith("o4-"))!.subject).toContain("appel de charges Appel de test");
    const r = await inSigma(() => accounts.sendDueReminders(admin.actor, sigma, coproA));
    expect(r.sent).toBeGreaterThan(0);
    const reminders = sent.slice(before).filter((n) => n.kind === "syndic-reminder");
    expect(reminders.find((n) => n.to.email?.startsWith("o3-"))!.subject).toMatch(/recordatorio \(nivel \d\)/);
    expect(reminders.find((n) => n.to.email?.startsWith("o5-"))!.subject).toMatch(/relance \(niveau \d\)/);
    // The reminder letter (PDF) of an English-speaking copropriétaire.
    const rem = await db.coproReminder.findFirst({ where: { coproprieteId: coproA, ownerId: owner.o2 } });
    if (rem) {
      const { GET: letter } = await import("@/app/admin/syndic/[id]/relances/[reminderId]/route");
      const res = await letter(new Request("http://localhost:3100/x", { headers: admin.headers }), { params: Promise.resolve({ id: coproA, reminderId: rem.id }) });
      expect(pdfText(new Uint8Array(await res.arrayBuffer()))).toContain("unpaid co-ownership charges");
    }
  });
});
