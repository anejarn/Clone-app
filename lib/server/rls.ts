import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";
import { db } from "./db";
import { ORG_ID_RE, rlsEnabled, runAsSystem, runInOrganization } from "./db-scope";

/**
 * Organization isolation in the database (PostgreSQL row-level security), on top of the organizationId filter every
 * query already carries. The policies « org_isolation » (migrations 20261128090000_deploy_health_rls and
 * 20261202090000_rls_enforced) show and accept a row only when its organization is the transaction's setting
 * app.organization_id, for the role sigma_app. With DATABASE_RLS=on (production, the test suites) `db` applies them to
 * every query: see lib/server/db-scope.ts for how a query gets its organization and docs/DEPLOIEMENT.md for the bypasses.
 *
 * withOrganizationScope(organizationId, fn) runs fn in one transaction confined to organizationId, explicitly (it sets
 * the role and the setting itself, so it confines even when `db` was created with DATABASE_RLS off). With
 * { enabled: false } fn runs on the owner role, the code filter alone applying.
 */

export { bindRequestToOrganization, currentScope, rlsEnabled, runAsSystem, runInOrganization, runWithoutScope } from "./db-scope";

export async function withOrganizationScope<T>(
  organizationId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  opts: { enabled?: boolean; timeout?: number } = {},
): Promise<T> {
  if (!ORG_ID_RE.test(organizationId)) throw new Error("withOrganizationScope: invalid organization id");
  const enabled = opts.enabled ?? rlsEnabled();
  const run = () =>
    db.$transaction(
      async (tx) => {
        if (enabled) {
          await tx.$executeRaw`SELECT set_config('role', 'sigma_app', true), set_config('app.organization_id', ${organizationId}, true)`;
        }
        return fn(tx);
      },
      { timeout: opts.timeout ?? 15_000 },
    );
  return enabled ? runInOrganization(organizationId, run) : runAsSystem("withOrganizationScope disabled", run);
}
