import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/lib/generated/prisma/client";
import { rlsEnabled, scopedAdapter } from "./db-scope";

/**
 * One client (and connection pool) per process; dev hot reloads reuse it via globalThis.
 *
 * - `db`: the application's client. With DATABASE_RLS=on every query runs with the scope of lib/server/db-scope.ts
 *   (role sigma_app + app.organization_id): bound by the authorization helpers, the public catalogue and the guest-token
 *   paths; anything left unscoped reads no row of an organization-scoped table (fail closed).
 * - `systemDb`: the owner connection, row-level security bypassed, for the few callers that must work before any
 *   organization is known: Better Auth (sessions, accounts, sign-in), the organization lookup by slug
 *   (lib/server/org.ts). Every import of it is a documented bypass (docs/DEPLOIEMENT.md); with DATABASE_RLS off it is
 *   the same client as `db`.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient; systemPrisma?: PrismaClient };

function createClient(scoped: boolean) {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set (see .env.example)");
  const factory = new PrismaPg({ connectionString });
  return new PrismaClient({ adapter: scoped ? scopedAdapter(factory) : factory });
}

const rls = rlsEnabled();
export const db = globalForPrisma.prisma ?? createClient(rls);
export const systemDb = globalForPrisma.systemPrisma ?? (rls ? createClient(false) : db);
if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
  globalForPrisma.systemPrisma = systemDb;
}
