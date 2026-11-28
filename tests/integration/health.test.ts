import { mkdtemp, mkdir, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/lib/server/db";
import { checkHealth, recordHeartbeat, workerId } from "@/lib/server/health";

/** GET /api/health's report (lib/server/health.ts): states and aggregates, never personal data. */

const migrations = path.join(process.cwd(), "prisma", "migrations");

afterAll(async () => {
  await db.workerHeartbeat.deleteMany({});
});

describe("health", () => {
  it("is down without a worker heartbeat, ok with a fresh one, down again once it is 3 minutes old", async () => {
    await db.workerHeartbeat.deleteMany({});
    const now = new Date();
    let r = await checkHealth({ now });
    expect(r.checks.database.status).toBe("ok");
    expect(r.checks.migrations).toEqual({ status: "ok", pending: 0, failed: 0 });
    expect(r.checks.worker).toEqual({ status: "down", ageSeconds: null });
    expect(r.status).toBe("down");

    await recordHeartbeat(new Date(now.getTime() - 60_000), now);
    r = await checkHealth({ now: new Date(now.getTime() + 30_000) });
    expect(r.checks.worker).toEqual({ status: "ok", ageSeconds: 30 });
    expect(r.status).not.toBe("down");
    r = await checkHealth({ now: new Date(now.getTime() + 4 * 60_000) });
    expect(r.checks.worker.status).toBe("down");
    expect(await db.workerHeartbeat.count({ where: { worker: workerId() } })).toBe(1);
  });

  it("is down when a shipped migration is not applied", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "sigma-migrations-"));
    try {
      for (const m of (await readdir(migrations, { withFileTypes: true })).filter((d) => d.isDirectory())) await mkdir(path.join(dir, m.name));
      await mkdir(path.join(dir, "29991231000000_not_applied"));
      const r = await checkHealth({ migrationsDir: dir });
      expect(r.checks.migrations).toEqual({ status: "down", pending: 1, failed: 0 });
      expect(r.status).toBe("down");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("reports the iCal feeds as counts and ages, and nothing personal", async () => {
    await recordHeartbeat(new Date());
    const r = await checkHealth();
    expect(r.checks.ical.feeds).toBeGreaterThanOrEqual(0);
    expect(["ok", "degraded"]).toContain(r.checks.ical.status);
    if (r.checks.ical.stale) expect(r.status).toBe("degraded");
    const json = JSON.stringify(r);
    // Only status words, numbers and the date: no names, e-mails, ids or URLs.
    const strings = json.match(/"[^"]*"/g)!.map((s) => s.slice(1, -1));
    for (const s of strings) expect(s).toMatch(/^(status|checkedAt|checks|database|migrations|pending|failed|worker|ageSeconds|ical|feeds|stale|oldestAgeSeconds|inboundEmail|lastAgeSeconds|ok|degraded|down|not_configured|\d{4}-\d\d-\d\dT[\d:.]+Z)$/);
  });
});
