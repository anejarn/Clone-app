import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/generated/prisma/enums";

/**
 * Rondes de sécurité (syndic), through the real functions and actions, row-level security on: an associé adds the
 * checkpoints of a residence; a guard (agent) records a passage from a checkpoint's QR code — time, position, distance
 * to the point (whose position is the first precise passage's); the journal (an associé all, a guard their own);
 * nothing crosses organizations, in the application or in the database.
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
const patrols = await import("@/lib/server/syndic/patrols");
const actions = await import("@/app/admin/rondes/actions");
const { sigmaOrgId } = await import("./helpers");
const { signedInMember } = await import("./staff");

type Authorized = import("@/lib/server/authz").Authorized;
interface Member {
  id: string;
  headers: Headers;
  actor: Authorized;
}

const sigma = await sigmaOrgId();
const TAG = `PT${Date.now()}`;
const users: string[] = [];
let otherOrg: string;
let admin: Member;
let guard: Member;
let guard2: Member;
let otherAdmin: Member;
let copro: string;
let otherCopro: string;

const as = (h: Headers) => {
  ctx.headers = h;
};
const inOrg = <T,>(org: string, fn: () => Promise<T>) => runInOrganization(org, fn);
function form(values: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.append(k, v);
  return f;
}
async function member(role: Role, organizationId: string): Promise<Member> {
  const m = await signedInMember({ role, organizationId, twoFactor: true, name: `${role} ${TAG}` });
  users.push(m.user.id);
  return { id: m.user.id, headers: m.headers, actor: { user: { id: m.user.id, name: m.user.name, email: m.user.email, role, twoFactorEnabled: true }, organizationId } };
}
const HERE = { lat: 31.6295, lng: -7.9811 };

beforeAll(async () => {
  otherOrg = (await db.organization.create({ data: { name: "Autre syndic rondes", slug: `pt-${TAG.toLowerCase()}` } })).id;
  admin = await member("ADMIN", sigma);
  guard = await member("AGENT", sigma);
  guard2 = await member("AGENT", sigma);
  otherAdmin = await member("ADMIN", otherOrg);
  copro = (await inOrg(sigma, () => setup.createCopropriete(admin.actor, { name: `Résidence Rondes ${TAG}`, address: "", city: "Marrakech", generalTotal: 1000 }))).id;
  otherCopro = (await inOrg(otherOrg, () => setup.createCopropriete(otherAdmin.actor, { name: `Résidence Autre ${TAG}`, address: "", city: "", generalTotal: 100 }))).id;
});

afterAll(async () => {
  await db.copropriete.deleteMany({ where: { id: { in: [copro, otherCopro].filter(Boolean) } } });
  await db.auditLog.deleteMany({ where: { OR: [{ organizationId: otherOrg }, { actorId: { in: users } }] } });
  await db.user.deleteMany({ where: { OR: [{ organizationId: otherOrg }, { id: { in: users } }] } });
  await db.organization.delete({ where: { id: otherOrg } });
}, 60_000);

describe("checkpoints", () => {
  it("an associé adds them; an agent cannot; a name is required; another organization's residence is not found", async () => {
    as(admin.headers);
    expect(await actions.addPatrolPointAction(copro, {}, form({ name: "Entrée principale" }))).toEqual({ message: "Point de passage ajouté." });
    expect(await actions.addPatrolPointAction(copro, {}, form({ name: "Parking -1" }))).toEqual({ message: "Point de passage ajouté." });
    expect(await actions.addPatrolPointAction(copro, {}, form({ name: " " }))).toEqual({ error: "Nom du point : 1 à 80 caractères." });
    expect(await actions.addPatrolPointAction(otherCopro, {}, form({ name: "Intrus" }))).toEqual({ error: "Copropriété introuvable." });
    as(guard.headers);
    expect((await actions.addPatrolPointAction(copro, {}, form({ name: "Par un agent" }))).error).toBeTruthy();
    const points = await inOrg(sigma, () => patrols.patrolPoints(admin.actor, copro));
    expect(points.map((p) => p.name)).toEqual(["Entrée principale", "Parking -1"]);
    expect(points.every((p) => p.active && !p.located && p.lastScan === null && p.token.length >= 20)).toBe(true);
    expect(new Set(points.map((p) => p.token)).size).toBe(2);
  });
});

describe("a guard's passage", () => {
  it("is recorded from the QR code's token, with the position; the first precise one tells where the point is", async () => {
    const [entry, parking] = await inOrg(sigma, () => patrols.patrolPoints(admin.actor, copro));
    as(guard.headers);
    expect(await inOrg(sigma, () => patrols.patrolPointByToken(guard.actor, entry.token))).toMatchObject({ name: "Entrée principale", active: true });
    // A vague first reading does not fix the point.
    expect((await actions.recordScanAction(parking.token, { ...HERE, accuracyM: 400 }, "")).message).toMatch(/^Passage enregistré à \d{2}:\d{2}\.$/);
    expect((await db.patrolPoint.findUniqueOrThrow({ where: { id: parking.id } })).lat).toBeNull();
    expect((await actions.recordScanAction(entry.token, { ...HERE, accuracyM: 8 }, "Porte du local vélos ouverte")).message).toMatch(/^Passage enregistré/);
    expect(await db.patrolPoint.findUniqueOrThrow({ where: { id: entry.id } })).toMatchObject(HERE);
    // Again a moment later: one passage, said so.
    expect(await actions.recordScanAction(entry.token, HERE, "")).toEqual({ message: "Passage déjà enregistré il y a un instant." });
    expect(await db.patrolScan.count({ where: { pointId: entry.id } })).toBe(1);
    // A colleague passes 3 km away from the point (the code was photographed?): recorded, and shown as away.
    as(guard2.headers);
    expect((await actions.recordScanAction(entry.token, { lat: HERE.lat + 0.027, lng: HERE.lng, accuracyM: 10 }, "")).message).toMatch(/^Passage enregistré/);
    // No position at all: recorded too.
    expect((await actions.recordScanAction(parking.token, null, "")).message).toMatch(/^Passage enregistré/);

    const all = await inOrg(sigma, () => patrols.patrolScans(admin.actor, { coproprieteId: copro }));
    expect(all).toHaveLength(4);
    const first = all.find((s) => s.note)!;
    expect(first).toMatchObject({ pointName: "Entrée principale", note: "Porte du local vélos ouverte", guard: { id: guard.id }, position: { distanceM: 0, accuracyM: 8 } });
    const far = all.find((s) => s.guard.id === guard2.id && s.pointName === "Entrée principale")!;
    expect(far.position!.distanceM).toBeGreaterThan(2_900);
    expect(all.find((s) => s.guard.id === guard2.id && s.pointName === "Parking -1")!.position).toBeNull();
    // A guard reads their own passages only.
    const mine = await inOrg(sigma, () => patrols.patrolScans(guard.actor));
    expect(mine.length).toBeGreaterThanOrEqual(2);
    expect(mine.every((s) => s.guard.id === guard.id)).toBe(true);
    // The guards' page lists the residence, each point with its last passage.
    const res = (await inOrg(sigma, () => patrols.patrolResidences(guard.actor))).find((r) => r.id === copro)!;
    expect(res.points.map((p) => [p.name, p.located, p.lastScan?.by])).toEqual([
      ["Entrée principale", true, guard2.actor.user.name],
      ["Parking -1", false, guard2.actor.user.name],
    ]);
  });

  it("a point out of use refuses passages and leaves the guards' list; forgetting its position lets the next passage fix it", async () => {
    const [entry, parking] = await inOrg(sigma, () => patrols.patrolPoints(admin.actor, copro));
    as(admin.headers);
    expect(await actions.togglePatrolPointAction(parking.id, false, {}, form({}))).toEqual({ message: "Point mis hors service." });
    expect(await actions.resetPatrolPointAction(entry.id, {}, form({}))).toEqual({ message: "Position oubliée : le prochain passage précis la fixera." });
    as(guard.headers);
    expect(await actions.recordScanAction(parking.token, HERE, "")).toEqual({ error: "Ce point de passage n'est plus utilisé." });
    expect((await actions.togglePatrolPointAction(parking.id, true, {}, form({}))).error).toBeTruthy();
    const res = (await inOrg(sigma, () => patrols.patrolResidences(guard.actor))).find((r) => r.id === copro)!;
    expect(res.points.map((p) => p.name)).toEqual(["Entrée principale"]);
    // Past passages stay in the journal.
    expect(await inOrg(sigma, () => patrols.patrolScans(admin.actor, { coproprieteId: copro }))).toHaveLength(4);
    const moved = { lat: HERE.lat + 0.001, lng: HERE.lng, accuracyM: 12 };
    await inOrg(sigma, () => patrols.recordPatrolScan(guard.actor, entry.token, moved, "", new Date(Date.now() + 10 * 60_000)));
    expect(await db.patrolPoint.findUniqueOrThrow({ where: { id: entry.id } })).toMatchObject({ lat: moved.lat, lng: moved.lng });
  });
});

describe("organizations are isolated", () => {
  it("another organization's member can neither read, scan nor change a checkpoint — in the application and in the database", async () => {
    const [entry] = await inOrg(sigma, () => patrols.patrolPoints(admin.actor, copro));
    as(otherAdmin.headers);
    expect(await inOrg(otherOrg, () => patrols.patrolPointByToken(otherAdmin.actor, entry.token))).toBeNull();
    expect(await actions.recordScanAction(entry.token, HERE, "")).toEqual({ error: "Point de passage introuvable." });
    expect(await actions.togglePatrolPointAction(entry.id, false, {}, form({}))).toEqual({ error: "Point de passage introuvable." });
    expect(await inOrg(otherOrg, () => patrols.patrolPoints(otherAdmin.actor, copro))).toEqual([]);
    expect(await inOrg(otherOrg, () => patrols.patrolScans(otherAdmin.actor))).toEqual([]);
    expect(await inOrg(otherOrg, () => patrols.patrolResidences(otherAdmin.actor))).toEqual([]);
    // Row-level security: the rows themselves are out of reach from the other organization's scope.
    expect(await inOrg(otherOrg, () => db.patrolPoint.count({ where: { id: entry.id } }))).toBe(0);
    expect(await inOrg(otherOrg, () => db.patrolScan.count({ where: { pointId: entry.id } }))).toBe(0);
    await expect(inOrg(otherOrg, () => db.patrolPoint.create({ data: { organizationId: sigma, coproprieteId: copro, name: "x", token: `intrus-${TAG}-0123456789abcdef` } }))).rejects.toThrow();
    // A malformed token never reaches the database.
    as(guard.headers);
    expect(await actions.recordScanAction("../x", HERE, "")).toEqual({ error: "Point de passage introuvable." });
  });
});
