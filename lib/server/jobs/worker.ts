import "server-only";
import { isDue, nextDailyRun, runExclusive, type DailyJob, type Locker } from "@/lib/jobs/scheduler";
import type { Prisma } from "@/lib/generated/prisma/client";
import { alertStaleFeeds } from "../channels/alerts";
import { dueFeeds, syncFeed } from "../channels/sync";
import { db } from "../db";
import { purgeIdentities } from "../declarations/purge";
import { inboundEmailSources } from "@/lib/channels/email/sources";
import { ingestInboundEmail } from "../channels/email/process";
import { purgeDonePriceReminders, purgeInboundEmails } from "../channels/email/purge";
import { jobLocker } from "./locks";
import { runAutoMessages } from "../messaging/auto";
import { purgeGuestFlags } from "../admin/guest-flags";
import { recordHeartbeat } from "../health";
import { runPreventiveMaintenance } from "../quality/maintenance";
import { runPayments } from "../payments/jobs";
import { finalizeTerminations } from "../quality/mandates";
import { runQualityScores } from "../quality/score";
import { runRevenueManagement } from "../revenue/job";
import { runDailySummaries } from "../ai/summary";
import { runSyndicReminders } from "../syndic/accounts";
import { runResidentVisits } from "../resident/plans";

/**
 * The background worker (scripts/worker.ts, `pnpm worker`: a process of its own, never inside a web request). Each
 * tick (every 30 s):
 * - writes the worker's heartbeat (worker_heartbeats, read by GET /api/health);
 * - reads the iCal feeds that are due (each every 10 minutes ± 1 min; lib/server/channels/sync.ts), a few at a time;
 * - tells the associés about feeds not read successfully for more than an hour (once per feed);
 * - reads the booking e-mails of the pull sources (lib/channels/email/sources.ts: none until a receiving service is
 *   chosen; a push service posts to /api/inbound-email/<token> instead);
 * - every 10 minutes, the automatic messages of the stays (Lot 8, lib/server/messaging/auto.ts): plans, makes the due
 *   ones in the guest's language and hands them to their channel (without a provider: « À envoyer » in the inbox);
 * - runs the daily jobs that are due (DAILY_JOBS), at their hour in Marrakech (purges: identities, journals, booking
 *   e-mails, price reminders, the list of guests with a problem). Lot 11: mandate terminations, preventive maintenance, quality scores. Lot 12: revenue management (suggestions refreshed, automatic mode). Lot 13: the AI daily summary. V2-5: the syndic's automatic reminders. V2-6: the residents' monitoring visits.
 * Every job and feed runs under its Postgres advisory lock: several workers can run side by side, never the same job
 * twice at once. scheduled_jobs keeps when each daily job runs next and how its last run went.
 */

export const TICK_MS = 30_000;
const FEED_CONCURRENCY = 4;
const DAY = 86_400_000;

export const DAILY_JOBS: readonly DailyJob[] = [
  {
    // Travellers' identity data past the organization's retention delay (Lot 5, lib/server/declarations/purge.ts).
    name: "identity-purge",
    at: 3 * 60,
    run: async () => {
      const r = await purgeIdentities({ log: (l) => console.log(`[identity-purge] ${l}`) });
      return { stays: r.candidates.length, travelers: r.purgedTravelers, documents: r.purgedDocuments, failedFiles: r.failedFiles.length };
    },
  },
  {
    // « Ma journée »'s idempotency records (task_sync_operations) are kept 30 days.
    name: "task-sync-operations-purge",
    at: 3 * 60 + 20,
    run: async () => ({ deleted: (await db.taskSyncOperation.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 30 * DAY) } } })).count }),
  },
  {
    // The synchronisation journal is kept 90 days.
    name: "channel-sync-runs-purge",
    at: 3 * 60 + 40,
    run: async () => ({ deleted: (await db.channelSyncRun.deleteMany({ where: { startedAt: { lt: new Date(Date.now() - 90 * DAY) } } })).count }),
  },
  {
    // Booking e-mails (lot 7b): raw messages and details after 30 days, rows after 400 (lib/server/channels/email/purge.ts).
    name: "inbound-email-purge",
    at: 3 * 60 + 50,
    run: async () => ({ ...(await purgeInboundEmails()) }),
  },
  {
    // Price reminders marked done, after 180 days.
    name: "price-reminders-purge",
    at: 4 * 60,
    run: async () => ({ ...(await purgeDonePriceReminders()) }),
  },
  {
    // Lot 9c: entries of the list of guests with a problem past the organization's retention delay (default 2 years).
    name: "guest-flags-purge",
    at: 4 * 60 + 10,
    run: async () => ({ ...(await purgeGuestFlags()) }),
  },
  // Lot 11: terminations of mandates whose notice is over, preventive maintenance tasks and reminders, quality scores.
  {
    name: "mandate-terminations",
    at: 4 * 60 + 30,
    run: async () => ({ ...(await finalizeTerminations()) }),
  },
  {
    name: "preventive-maintenance",
    at: 5 * 60,
    run: async () => ({ ...(await runPreventiveMaintenance()) }),
  },
  {
    name: "quality-scores",
    at: 5 * 60 + 20,
    run: async () => ({ ...(await runQualityScores()) }),
  },
  {
    name: "revenue-management",
    at: 5 * 60 + 40,
    run: async () => ({ ...(await runRevenueManagement()) }),
  },
  {
    // V2-5: reminders of overdue charges, for the copropriétés that turned the automatic reminders on.
    name: "syndic-reminders",
    at: 6 * 60 + 20,
    run: async () => ({ ...(await runSyndicReminders()) }),
  },
  {
    // V2-6: the remote-monitoring visits due within a week (one request and its task per visit).
    name: "resident-visits",
    at: 6 * 60 + 35,
    run: async () => ({ ...(await runResidentVisits()) }),
  },
  {
    // Lot 13: the associés' daily summary, written by the AI from aggregated figures (organizations that turned it on).
    name: "ai-daily-summary",
    at: 6 * 60 + 50,
    run: async () => ({ ...(await runDailySummaries()) }),
  },
];

/** Jobs run every few minutes (not daily): name, interval, what they do. scheduled_jobs keeps their next run. */
export interface IntervalJob {
  name: string;
  everyMs: number;
  run: () => Promise<Record<string, unknown>>;
}

export const AUTO_MESSAGES_EVERY_MS = 10 * 60_000;

export const PAYMENTS_EVERY_MS = 10 * 60_000;

export const INTERVAL_JOBS: readonly IntervalJob[] = [
  { name: "auto-messages", everyMs: AUTO_MESSAGES_EVERY_MS, run: async () => ({ ...(await runAutoMessages()) }) },
  // V2-1: expired checkouts, bookings waiting for their payment, journal re-sync, balance reminders.
  { name: "payments", everyMs: PAYMENTS_EVERY_MS, run: async () => ({ ...(await runPayments()) }) },
];

/** Runs an interval job when it is due (its row's nextRunAt), under its lock. Returns whether it ran. */
export async function runIntervalJob(job: IntervalJob, opts: { locker?: Locker; now?: Date; force?: boolean } = {}): Promise<boolean> {
  const r = await runExclusive(opts.locker ?? jobLocker(), `job:${job.name}`, async () => {
    const now = opts.now ?? new Date();
    const row = await db.scheduledJob.findUnique({ where: { name: job.name } });
    if (row && !opts.force && !isDue(row.nextRunAt, now.getTime())) return false;
    if (!row) await db.scheduledJob.create({ data: { name: job.name, nextRunAt: now } });
    await db.scheduledJob.update({ where: { name: job.name }, data: { lastStartedAt: now } });
    let ok = true;
    let details: Record<string, unknown> = {};
    let error: string | null = null;
    try {
      details = await job.run();
    } catch (e) {
      ok = false;
      error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      console.error(`[worker] job ${job.name} failed: ${error}`);
    }
    await db.scheduledJob.update({
      where: { name: job.name },
      data: { lastFinishedAt: new Date(), lastOk: ok, lastError: error, lastDetails: details as Prisma.InputJsonObject, runCount: { increment: 1 }, nextRunAt: new Date(Date.now() + job.everyMs) },
    });
    return true;
  });
  return r.ran && r.value;
}

/** Reads every pull source of booking e-mails (none until a receiving service is chosen). */
export async function pollInboundEmails(): Promise<{ received: number; failed: number }> {
  let received = 0;
  let failed = 0;
  for (const source of inboundEmailSources()) {
    for (const organizationId of await source.organizations()) {
      for (const m of await source.fetchNew(organizationId)) {
        try {
          await ingestInboundEmail({ organizationId, raw: m.raw, via: "WEBHOOK", now: m.receivedAt });
          received++;
        } catch (e) {
          failed++;
          console.error(`[worker] e-mail from ${source.id}: ${(e as Error).message}`);
        }
      }
    }
  }
  return { received, failed };
}

/** Runs one daily job if it is due and nobody else is running it. Returns whether it ran. */
export async function runDailyJob(job: DailyJob, opts: { locker?: Locker; now?: Date; force?: boolean } = {}): Promise<boolean> {
  const locker = opts.locker ?? jobLocker();
  const r = await runExclusive(locker, `job:${job.name}`, async () => {
    const now = opts.now ?? new Date();
    const row = await db.scheduledJob.findUnique({ where: { name: job.name } });
    if (!row) {
      await db.scheduledJob.create({ data: { name: job.name, nextRunAt: opts.force ? now : nextDailyRun(now.getTime(), job.at) } });
      if (!opts.force) return false;
    } else if (!opts.force && !isDue(row.nextRunAt, now.getTime())) return false;
    await db.scheduledJob.update({ where: { name: job.name }, data: { lastStartedAt: now } });
    let ok = true;
    let details: Record<string, unknown> = {};
    let error: string | null = null;
    try {
      details = await job.run();
    } catch (e) {
      ok = false;
      error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      console.error(`[worker] job ${job.name} failed: ${error}`);
    }
    await db.scheduledJob.update({
      where: { name: job.name },
      data: { lastFinishedAt: new Date(), lastOk: ok, lastError: error, lastDetails: details as Prisma.InputJsonObject, runCount: { increment: 1 }, nextRunAt: nextDailyRun(Date.now(), job.at) },
    });
    return true;
  });
  return r.ran && r.value;
}

/** Reads the due feeds, FEED_CONCURRENCY at a time. */
export async function syncDueFeeds(now = new Date()): Promise<{ read: number; skipped: number }> {
  const ids = await dueFeeds(now);
  let read = 0;
  let skipped = 0;
  for (let i = 0; i < ids.length; i += FEED_CONCURRENCY) {
    const results = await Promise.all(
      ids.slice(i, i + FEED_CONCURRENCY).map(async (id) => {
        // Another worker may have read it since the list was made: syncFeed's lock skips it then, and a fresh
        // nextSyncAt is checked again under the lock.
        const f = await db.channelFeed.findUnique({ where: { id }, select: { nextSyncAt: true } });
        if (!f || f.nextSyncAt > new Date()) return true;
        return (await syncFeed(id, { trigger: "SCHEDULED" })).skipped;
      }),
    );
    for (const s of results) {
      if (s) skipped++;
      else read++;
    }
  }
  return { read, skipped };
}

const WORKER_STARTED_AT = new Date();

export async function tick(): Promise<void> {
  // The heartbeat first (GET /api/health: the worker is « down » after 3 minutes without one).
  try {
    await recordHeartbeat(WORKER_STARTED_AT);
  } catch (e) {
    console.error(`[worker] heartbeat: ${(e as Error).message}`);
  }
  try {
    const r = await syncDueFeeds();
    if (r.read) console.log(`[worker] ${r.read} calendrier(s) lu(s)`);
  } catch (e) {
    console.error(`[worker] feeds: ${(e as Error).message}`);
  }
  try {
    await runExclusive(jobLocker(), "job:stale-feed-alerts", () => alertStaleFeeds());
  } catch (e) {
    console.error(`[worker] stale alerts: ${(e as Error).message}`);
  }
  try {
    if (inboundEmailSources().length) await runExclusive(jobLocker(), "job:inbound-email-poll", () => pollInboundEmails());
  } catch (e) {
    console.error(`[worker] booking e-mails: ${(e as Error).message}`);
  }
  for (const job of INTERVAL_JOBS) {
    try {
      await runIntervalJob(job);
    } catch (e) {
      console.error(`[worker] job ${job.name}: ${(e as Error).message}`);
    }
  }
  for (const job of DAILY_JOBS) {
    try {
      if (await runDailyJob(job)) console.log(`[worker] job ${job.name} done`);
    } catch (e) {
      console.error(`[worker] job ${job.name}: ${(e as Error).message}`);
    }
  }
}
