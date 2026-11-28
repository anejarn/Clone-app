import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";
import { db } from "./db";

/**
 * Organization isolation in the database (PostgreSQL row-level security), on top of the organizationId filter every
 * query already carries. Migration 20261128090000_deploy_health_rls enables a policy « org_isolation » on every
 * organization-scoped table (and on organizations): a row is visible, and may be written, only when its
 * organizationId equals the transaction's setting app.organization_id. The policies bind the role sigma_app only;
 * the tables' owner (migrations, seed, worker, the pre-authentication lookups such as a guide link or an inbound
 * e-mail token) bypasses them.
 *
 * withOrganizationScope(organizationId, fn) runs fn in one transaction that, when DATABASE_RLS=on, first does
 * SET LOCAL ROLE sigma_app and SET LOCAL app.organization_id: any query of fn that reaches another organization's rows
 * then reads nothing and writes nothing (an INSERT or UPDATE into another organization fails). With the flag off
 * (default, development and tests), fn runs in a plain transaction and only the code filter applies.
 *
 * What is enforced today: the policies exist in every database migrated; code that goes through this function with the
 * flag on is confined to its organization. The pages and API routes still use `db` directly (owner role), so the
 * application as a whole is protected by the code filter, not yet by the policies: routing them through this function
 * is the remaining work (docs/DEPLOIEMENT.md).
 */

export function rlsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.DATABASE_RLS === "on";
}

/** The ids are cuid-like or fixed slugs ([A-Za-z0-9_-]); anything else is refused before it reaches SQL. */
const ORG_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export async function withOrganizationScope<T>(
  organizationId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  opts: { enabled?: boolean; timeout?: number } = {},
): Promise<T> {
  if (!ORG_ID_RE.test(organizationId)) throw new Error("withOrganizationScope: invalid organization id");
  const enabled = opts.enabled ?? rlsEnabled();
  return db.$transaction(
    async (tx) => {
      if (enabled) {
        await tx.$executeRawUnsafe("SET LOCAL ROLE sigma_app");
        await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
      }
      return fn(tx);
    },
    { timeout: opts.timeout ?? 15_000 },
  );
}
