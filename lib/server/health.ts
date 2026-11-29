import "server-only";
import { hostname } from "node:os";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { db } from "./db";
import { runAsSystem } from "./db-scope";

/**
 * Health of the service, for GET /api/health (uptime monitor) and the public page /etat. Aggregates only: no names,
 * no ids, no addresses, no error messages (nothing personal, nothing internal).
 *
 * - database: a SELECT 1 within 3 s.
 * - migrations: none failed, none of the image's migrations (prisma/migrations) missing from _prisma_migrations.
 * - worker: age of the latest heartbeat (scripts/worker.ts writes one per tick, every 30 s); stale after 3 minutes.
 * - ical: active import feeds, how many were not read successfully for more than an hour, and the oldest age.
 * - inboundEmail: only once an organization has a receiving address: age of the last booking e-mail received.
 *
 * "down" (HTTP 503) when the database, the migrations or the worker fail; "degraded" (HTTP 200) when iCal feeds or the
 * booking e-mails are late; else "ok".
 */

export type CheckStatus = "ok" | "degraded" | "down" | "not_configured";

export interface HealthReport {
  status: "ok" | "degraded" | "down";
  checkedAt: string;
  checks: {
    database: { status: CheckStatus };
    migrations: { status: CheckStatus; pending?: number; failed?: number };
    worker: { status: CheckStatus; ageSeconds?: number | null };
    ical: { status: CheckStatus; feeds?: number; stale?: number; oldestAgeSeconds?: number | null };
    inboundEmail: { status: CheckStatus; lastAgeSeconds?: number | null };
  };
}

export const WORKER_STALE_MS = 3 * 60_000;
export const FEED_STALE_MS = 60 * 60_000;
const DEFAULT_EMAIL_SILENCE_HOURS = 72;

const seconds = (ms: number) => Math.max(0, Math.round(ms / 1000));

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms).unref?.())]);
}

/** The migrations shipped with this build (prisma/migrations next to the app), or null when not readable. */
async function shippedMigrations(dir = path.join(process.cwd(), "prisma", "migrations")): Promise<string[] | null> {
  try {
    // Read at run time from the image's prisma/migrations (Dockerfile), not traced into the build output.
    return (await readdir(/* turbopackIgnore: true */ dir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return null;
  }
}

/**
 * Platform-wide checks (migrations, worker heartbeat, last inbound e-mail of any organization): they run on the owner
 * role (documented bypass, docs/DEPLOIEMENT.md); the report holds statuses and ages only, no organization's data.
 */
export function checkHealth(opts: { now?: Date; env?: Record<string, string | undefined>; migrationsDir?: string } = {}): Promise<HealthReport> {
  return runAsSystem("health checks", () => platformHealth(opts));
}

async function platformHealth(opts: { now?: Date; env?: Record<string, string | undefined>; migrationsDir?: string }): Promise<HealthReport> {
  const now = opts.now ?? new Date();
  const env = opts.env ?? process.env;
  const checks: HealthReport["checks"] = {
    database: { status: "down" },
    migrations: { status: "down" },
    worker: { status: "down" },
    ical: { status: "down" },
    inboundEmail: { status: "not_configured" },
  };
  try {
    await withTimeout(db.$queryRaw`SELECT 1`, 3000);
    checks.database.status = "ok";
  } catch {
    return finish(now, checks);
  }

  try {
    const applied = await db.$queryRaw<{ migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }[]>`
      SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations`;
    const done = new Set(applied.filter((m) => m.finished_at && !m.rolled_back_at).map((m) => m.migration_name));
    const failed = applied.filter((m) => !m.finished_at && !m.rolled_back_at).length;
    const shipped = await shippedMigrations(opts.migrationsDir);
    const pending = shipped ? shipped.filter((m) => !done.has(m)).length : 0;
    checks.migrations = { status: failed || pending ? "down" : "ok", pending, failed };
  } catch {
    // No _prisma_migrations: never migrated.
  }

  try {
    const beat = await db.workerHeartbeat.findFirst({ orderBy: { beatAt: "desc" }, select: { beatAt: true } });
    const age = beat ? now.getTime() - beat.beatAt.getTime() : null;
    checks.worker = { status: age !== null && age <= WORKER_STALE_MS ? "ok" : "down", ageSeconds: age === null ? null : seconds(age) };
  } catch {
    /* down */
  }

  try {
    const feeds = await db.channelFeed.findMany({
      where: { importUrlEnc: { not: null }, importEnabled: true, listing: { category: "HOME" } },
      select: { lastSuccessAt: true, importUrlSetAt: true, createdAt: true },
    });
    const ages = feeds.map((f) => now.getTime() - (f.lastSuccessAt ?? f.importUrlSetAt ?? f.createdAt).getTime());
    const stale = ages.filter((a) => a > FEED_STALE_MS).length;
    checks.ical = { status: stale ? "degraded" : "ok", feeds: feeds.length, stale, oldestAgeSeconds: ages.length ? seconds(Math.max(...ages)) : null };
  } catch {
    /* down */
  }

  try {
    const configured = await db.organization.count({ where: { inboundEmailTokenHash: { not: null } } });
    if (configured) {
      const last = await db.inboundEmail.findFirst({ orderBy: { receivedAt: "desc" }, select: { receivedAt: true } });
      const age = last ? now.getTime() - last.receivedAt.getTime() : null;
      const silenceMs = (Number(env.HEALTH_INBOUND_EMAIL_MAX_SILENCE_HOURS) || DEFAULT_EMAIL_SILENCE_HOURS) * 3_600_000;
      checks.inboundEmail = { status: age !== null && age <= silenceMs ? "ok" : "degraded", lastAgeSeconds: age === null ? null : seconds(age) };
    }
  } catch {
    checks.inboundEmail = { status: "degraded" };
  }
  return finish(now, checks);
}

function finish(now: Date, checks: HealthReport["checks"]): HealthReport {
  const critical = [checks.database, checks.migrations, checks.worker];
  const all = Object.values(checks);
  const status = critical.some((c) => c.status === "down") ? "down" : all.some((c) => c.status === "degraded" || c.status === "down") ? "degraded" : "ok";
  return { status, checkedAt: now.toISOString(), checks };
}

/** This worker process's id in worker_heartbeats. */
export const workerId = () => `${hostname()}:${process.pid}`.slice(0, 120);

/** Called by the worker at every tick: one row per process, rows of workers gone for a day removed. */
export async function recordHeartbeat(startedAt: Date, now = new Date()): Promise<void> {
  const worker = workerId();
  await db.workerHeartbeat.upsert({ where: { worker }, create: { worker, startedAt, beatAt: now }, update: { beatAt: now } });
  await db.workerHeartbeat.deleteMany({ where: { beatAt: { lt: new Date(now.getTime() - 86_400_000) } } });
}
