import { AsyncLocalStorage } from "node:async_hooks";
import type { PrismaPg } from "@prisma/adapter-pg";
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";

/**
 * Which organization the database may show the current code (PostgreSQL row-level security, lib/server/rls.ts).
 * No "server-only" here: db.ts, the worker and the tests all load it.
 *
 * With DATABASE_RLS=on, `db` (lib/server/db.ts) runs every query through scopedAdapter() below: each statement outside a
 * transaction gets its own short transaction, and every transaction starts with
 *   set_config('role', 'sigma_app', true), set_config('app.organization_id', <org or ''>, true)
 * so the policies « org_isolation » apply. The scope of a query is, in this order:
 * 1. an explicit scope (AsyncLocalStorage): runInOrganization(orgId, fn), runAsSystem(reason, fn);
 * 2. the organization the current HTTP request is bound to: bindRequestToOrganization(orgId), called by checkAccess()
 *    (every requireAdmin* / requireRole* / requireOwner* helper), publicOrgId() (public catalogue, guest account
 *    pages) and the guest-token resolvers (guide, check-in, iCal export, inbound e-mail, invitation);
 * 3. the process default: « none » in the web server, so a query nobody scoped reads no row of an
 *    organization-scoped table and can't write one (fail closed); « system » (owner role, policies bypassed) only
 *    where a process says so explicitly: the worker and the scripts (setDefaultScope), the integration tests' fixtures.
 * The owner connection used on purpose (Better Auth, the organization lookup by slug) is `systemDb` in db.ts.
 *
 * The request binding is keyed by Next.js's per-request work store (the same object for the page, its server actions and
 * route handlers of one request, at build time for one prerendered page); state lives on globalThis because Next.js may
 * load this module once per bundle layer.
 */

export type DbScope =
  | { kind: "organization"; organizationId: string }
  | { kind: "system"; reason: string }
  | { kind: "none" };

interface ScopeState {
  storage: AsyncLocalStorage<DbScope>;
  requests: WeakMap<object, string>;
  defaultScope: DbScope;
}

const STATE_KEY = Symbol.for("sigma.db-scope");
const g = globalThis as unknown as { [STATE_KEY]?: ScopeState };
const state: ScopeState = (g[STATE_KEY] ??= { storage: new AsyncLocalStorage<DbScope>(), requests: new WeakMap(), defaultScope: { kind: "none" } });

/** The ids are cuid-like or fixed slugs ([A-Za-z0-9_-]); anything else is refused before it reaches SQL. */
export const ORG_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function checkId(organizationId: string): void {
  if (typeof organizationId !== "string" || !ORG_ID_RE.test(organizationId)) throw new Error("db scope: invalid organization id");
}

export function rlsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.DATABASE_RLS === "on";
}

function requestKey(): object | undefined {
  try {
    return workAsyncStorage.getStore() ?? undefined;
  } catch {
    return undefined;
  }
}

/** The scope a query issued here would run with. */
export function currentScope(): DbScope {
  const explicit = state.storage.getStore();
  if (explicit) return explicit;
  const key = requestKey();
  const bound = key ? state.requests.get(key) : undefined;
  if (bound) return { kind: "organization", organizationId: bound };
  return state.defaultScope;
}

/**
 * Binds the current HTTP request (or prerendered page) to an organization: every later query of the request without an
 * explicit scope runs confined to it. Binding the same organization again is a no-op; another organization is refused
 * (one request serves one organization), as is a call outside a request (returns false, nothing bound: the caller's
 * queries keep the explicit or default scope).
 */
export function bindRequestToOrganization(organizationId: string): boolean {
  checkId(organizationId);
  const key = requestKey();
  if (!key) return false;
  const bound = state.requests.get(key);
  if (bound && bound !== organizationId) throw new Error("db scope: this request is already bound to another organization");
  state.requests.set(key, organizationId);
  return true;
}

/** fn and everything it awaits run confined to organizationId (the guest-token and webhook paths, tests). */
export function runInOrganization<T>(organizationId: string, fn: () => T): T {
  checkId(organizationId);
  return runScoped({ kind: "organization", organizationId }, fn);
}

/**
 * Runs fn under scope. A Prisma query (`db.x.findMany()`) is lazy: it starts when awaited, so a thenable returned by fn
 * is started here, inside the scope, rather than by the caller's await outside it.
 */
function runScoped<T>(scope: DbScope, fn: () => T): T {
  return state.storage.run(scope, () => {
    const result = fn();
    if (result && typeof (result as { then?: unknown }).then === "function" && !(result instanceof Promise)) {
      const thenable = result as unknown as PromiseLike<unknown>;
      return new Promise((resolve, reject) => thenable.then(resolve, reject)) as T;
    }
    return result;
  });
}

/** fn runs on the owner role, policies bypassed. Every call names why; keep them few and reviewed (docs/DEPLOIEMENT.md). */
export function runAsSystem<T>(reason: string, fn: () => T): T {
  return runScoped({ kind: "system", reason }, fn);
}

/** fn runs with no organization at all: org-scoped tables read nothing (tests of the fail-closed default). */
export function runWithoutScope<T>(fn: () => T): T {
  return runScoped({ kind: "none" }, fn);
}

/** The scope of queries nobody scoped, for the whole process. Only process entry points call it (worker, scripts, tests). */
export function setDefaultScope(scope: DbScope): void {
  if (scope.kind === "organization") checkId(scope.organizationId);
  state.defaultScope = scope;
}

// --- The driver adapter wrapper -------------------------------------------------------------------------------------

type Adapter = Awaited<ReturnType<PrismaPg["connect"]>>;
type Tx = Awaited<ReturnType<Adapter["startTransaction"]>>;
type Query = Parameters<Adapter["queryRaw"]>[0];

function scopeStatement(scope: Exclude<DbScope, { kind: "system" }>): Query {
  const org = scope.kind === "organization" ? scope.organizationId : "";
  return {
    sql: "SELECT set_config('role', 'sigma_app', true), set_config('app.organization_id', $1, true)",
    args: [org],
    argTypes: [{ scalarType: "string", arity: "scalar" }],
  } as unknown as Query;
}

const COMMIT = { sql: "COMMIT", args: [], argTypes: [] } as unknown as Query;
const ROLLBACK = { sql: "ROLLBACK", args: [], argTypes: [] } as unknown as Query;

/** One statement in its own scoped transaction. */
async function scopedStatement<R>(adapter: Adapter, scope: Exclude<DbScope, { kind: "system" }>, run: (tx: Tx) => Promise<R>): Promise<R> {
  const tx = await adapter.startTransaction();
  try {
    await tx.executeRaw(scopeStatement(scope));
    const result = await run(tx);
    await tx.executeRaw(COMMIT);
    await tx.commit();
    return result;
  } catch (error) {
    try {
      await tx.executeRaw(ROLLBACK);
    } catch {
      // the connection is broken: released below
    }
    await tx.rollback();
    throw error;
  }
}

function wrapAdapter(adapter: Adapter): Adapter {
  const wrapped: Adapter = Object.create(adapter);
  wrapped.queryRaw = (query) => {
    const scope = currentScope();
    if (scope.kind === "system") return adapter.queryRaw(query);
    return scopedStatement(adapter, scope, (tx) => tx.queryRaw(query));
  };
  wrapped.executeRaw = (query) => {
    const scope = currentScope();
    if (scope.kind === "system") return adapter.executeRaw(query);
    return scopedStatement(adapter, scope, (tx) => tx.executeRaw(query));
  };
  wrapped.startTransaction = async (isolationLevel) => {
    // The scope of the code that opens the transaction (interactive or batch) holds for all of its statements.
    const scope = currentScope();
    const tx = await adapter.startTransaction(isolationLevel);
    if (scope.kind !== "system") {
      try {
        await tx.executeRaw(scopeStatement(scope));
      } catch (error) {
        await tx.executeRaw(ROLLBACK).catch(() => undefined);
        await tx.rollback();
        throw error;
      }
    }
    return tx;
  };
  wrapped.executeScript = (script) => {
    if (currentScope().kind !== "system") throw new Error("db scope: executeScript needs the system scope");
    return adapter.executeScript(script);
  };
  return wrapped;
}

/** The PrismaPg factory, every connection of which applies currentScope(). */
export function scopedAdapter(factory: PrismaPg): PrismaPg {
  const wrapped: PrismaPg = Object.create(factory);
  wrapped.connect = async () => wrapAdapter(await factory.connect());
  return wrapped;
}
