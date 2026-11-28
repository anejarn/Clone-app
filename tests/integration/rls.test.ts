import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/server/db";
import { rlsEnabled, withOrganizationScope } from "@/lib/server/rls";
import { sigmaOrgId } from "./helpers";

/**
 * Row-level security (migration 20261128090000_deploy_health_rls, lib/server/rls.ts), forced on here whatever
 * DATABASE_RLS says: inside an organization-scoped transaction, another organization's rows can't be read, updated,
 * deleted or created; outside one (owner role: migrations, seed, worker), everything stays visible.
 */

const sigma = await sigmaOrgId();
const TAG = `rls-${Date.now()}`;
let other: string;
let otherTemplate: string;
const on = { enabled: true };

beforeAll(async () => {
  other = (await db.organization.create({ data: { name: "Autre gestionnaire RLS", slug: TAG } })).id;
  otherTemplate = (await db.messageTemplate.create({ data: { organizationId: other, name: `Modèle ${TAG}`, bodies: { fr: "Bonjour" } } })).id;
});

afterAll(async () => {
  await db.messageTemplate.deleteMany({ where: { organizationId: other } });
  await db.organization.delete({ where: { id: other } });
});

describe("row-level security", () => {
  it("is off unless DATABASE_RLS=on", () => {
    expect(rlsEnabled({})).toBe(false);
    expect(rlsEnabled({ DATABASE_RLS: "1" })).toBe(false);
    expect(rlsEnabled({ DATABASE_RLS: "on" })).toBe(true);
  });

  it("covers every table that has an organizationId column, and the organizations", async () => {
    const rows = await db.$queryRaw<{ table_name: string; rls: boolean; policies: bigint }[]>`
      SELECT c.table_name, t.relrowsecurity AS rls,
             (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.table_name AND p.policyname = 'org_isolation') AS policies
      FROM information_schema.columns c JOIN pg_class t ON t.relname = c.table_name AND t.relnamespace = 'public'::regnamespace
      WHERE c.table_schema = 'public' AND (c.column_name = 'organizationId' OR (c.table_name = 'organizations' AND c.column_name = 'id'))`;
    // users.organizationId is nullable (guests): Better Auth's tables are protected by the code (lib/server/authz.ts).
    const missing = rows.filter((r) => r.table_name !== "users" && (!r.rls || Number(r.policies) !== 1)).map((r) => r.table_name);
    expect(missing).toEqual([]);
    expect(rows.length).toBeGreaterThan(40);
  });

  it("reads only the scope's organization", async () => {
    const seen = await withOrganizationScope(sigma, (tx) => tx.messageTemplate.findMany({ where: { organizationId: other } }), on);
    expect(seen).toEqual([]);
    const all = await withOrganizationScope(sigma, (tx) => tx.listing.findMany({ select: { organizationId: true } }), on);
    expect(all.length).toBeGreaterThan(0);
    expect(new Set(all.map((l) => l.organizationId))).toEqual(new Set([sigma]));
    expect(await withOrganizationScope(sigma, (tx) => tx.organization.findMany({ select: { id: true } }), on)).toEqual([{ id: sigma }]);
    // The other organization sees its own row.
    expect(await withOrganizationScope(other, (tx) => tx.messageTemplate.count(), on)).toBe(1);
  });

  it("refuses to update, delete or create another organization's rows", async () => {
    const upd = await withOrganizationScope(sigma, (tx) => tx.messageTemplate.updateMany({ where: { id: otherTemplate }, data: { name: "piraté" } }), on);
    expect(upd.count).toBe(0);
    const del = await withOrganizationScope(sigma, (tx) => tx.messageTemplate.deleteMany({ where: { id: otherTemplate } }), on);
    expect(del.count).toBe(0);
    await expect(withOrganizationScope(sigma, (tx) => tx.messageTemplate.create({ data: { organizationId: other, name: `Intrus ${TAG}`, bodies: {} } }), on)).rejects.toThrow();
    // Moving one of its own rows to another organization is refused too (WITH CHECK).
    await expect(withOrganizationScope(other, (tx) => tx.messageTemplate.update({ where: { id: otherTemplate }, data: { organizationId: sigma } }), on)).rejects.toThrow();
    const after = await db.messageTemplate.findUniqueOrThrow({ where: { id: otherTemplate } });
    expect(after).toMatchObject({ organizationId: other, name: `Modèle ${TAG}` });
  });

  it("without a scope (owner role), or with the flag off, the code filter is the only guard", async () => {
    expect(await db.messageTemplate.count({ where: { organizationId: other } })).toBe(1);
    expect(await withOrganizationScope(sigma, (tx) => tx.messageTemplate.count({ where: { organizationId: other } }), { enabled: false })).toBe(1);
  });

  it("refuses a malformed organization id before any SQL", async () => {
    await expect(withOrganizationScope("x'; DROP TABLE bookings; --", async () => 1, on)).rejects.toThrow(/invalid organization id/);
  });
});
