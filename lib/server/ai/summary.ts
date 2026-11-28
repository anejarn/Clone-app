import "server-only";
import { dailySummaryMessages, parseSummary, type DailyFacts } from "@/lib/ai/prompts";
import { todayInTimeZone } from "@/lib/dates";
import { notifier } from "@/lib/notifications";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { isoNight } from "@/lib/pricing";
import { dashboardCounts, lateCleanings } from "../admin/dashboard";
import type { Authorized } from "../authz";
import { syncAlerts } from "../channels/conflicts";
import { db } from "../db";
import { undeclaredArrivals } from "../declarations/travelers";
import { AppError } from "../errors";
import { toSendCount } from "../messaging/auto";
import { aiAvailability } from "./settings";
import { askAi } from "./run";

/**
 * Lot 13d: the associés' daily summary. The worker (job « ai-daily-summary », 06:50 in Marrakech) gathers the day's
 * figures of each organization that turned the feature on — arrivals and departures by home (no guest's name,
 * contact or nationality: the number of guests and the source only), tasks, breakdowns, alerts, figures — and asks
 * the AI for a short French text. Stored once per day (ai_daily_summaries), shown on the dashboard to the associés,
 * and e-mailed to them when the organization asked (lib/notifications; nothing is sent without an e-mail provider).
 * An associé can also write it again by hand (« Régénérer »), which replaces the day's text.
 */

const DAY = 86_400_000;

export async function dailyFacts(organizationId: string, today: Date): Promise<DailyFacts> {
  const yesterday = new Date(today.getTime() - DAY);
  const stays = { organizationId, status: "CONFIRMED" as const, source: { not: "OWNER" as const } };
  const [counts, arrivals, departures, tonight, tasks, urgent, sync, undeclared, toSend, late, requests, created, reviewsToAnswer] = await Promise.all([
    dashboardCounts(organizationId, today),
    db.booking.findMany({ where: { ...stays, checkIn: today }, select: { adults: true, children: true, source: true, listing: { select: { title: true } } }, orderBy: { listing: { title: "asc" } }, take: 40 }),
    db.booking.findMany({ where: { ...stays, checkOut: today }, select: { source: true, listing: { select: { title: true } } }, orderBy: { listing: { title: "asc" } }, take: 40 }),
    db.booking.findMany({ where: { ...stays, checkIn: { lte: today }, checkOut: { gt: today } }, select: { listingId: true, nightlyCents: true } }),
    db.task.groupBy({ by: ["type"], where: { organizationId, scheduledDate: today, status: { not: "CANCELLED" } }, _count: { _all: true } }),
    db.ticket.findMany({ where: { organizationId, priority: "URGENT", status: { in: ["OPEN", "IN_PROGRESS", "WAITING"] } }, select: { title: true }, orderBy: { createdAt: "asc" }, take: 5 }),
    syncAlerts(organizationId),
    undeclaredArrivals(organizationId, today, 1),
    toSendCount(organizationId),
    lateCleanings(organizationId, new Date(), 1),
    db.serviceRequest.count({ where: { organizationId, status: "NEW" } }),
    db.booking.aggregate({ where: { ...stays, createdAt: { gte: yesterday, lt: today } }, _count: { _all: true }, _sum: { totalCents: true } }),
    db.review.count({ where: { organizationId, reply: null, createdAt: { gte: new Date(today.getTime() - 30 * DAY) } } }),
  ]);
  const byType: Record<string, number> = {};
  for (const t of tasks) byType[t.type] = t._count._all;
  return {
    date: isoNight(today).split("-").reverse().join("/"),
    homes: counts.listings,
    occupiedTonight: new Set(tonight.map((b) => b.listingId)).size,
    arrivals: arrivals.map((b) => ({ home: b.listing.title, guests: b.adults + b.children, source: b.source })),
    departures: departures.map((b) => ({ home: b.listing.title, source: b.source })),
    tasks: { total: counts.tasksToday, unassigned: counts.tasksUnassigned, byType },
    tickets: { open: counts.ticketsOpen, urgent: counts.ticketsUrgent, urgentTitles: urgent.map((t) => t.title) },
    alerts: {
      licensesExpiring: counts.licensesExpiring,
      licensesPending: counts.licensesPending,
      syncConflicts: sync.openConflicts,
      staleFeeds: sync.stale + sync.failing,
      undeclaredArrivals: undeclared.count,
      messagesToSend: toSend,
      lateCleanings: late.count,
      serviceRequestsToHandle: requests,
    },
    figures: {
      bookingsCreatedYesterday: created._count._all,
      bookedYesterdayCents: created._sum.totalCents ?? 0,
      revenueTonightCents: tonight.reduce((s, b) => s + (b.nightlyCents ?? 0), 0),
      reviewsToAnswer,
    },
  };
}

/** Writes (or rewrites) the day's summary of one organization. `actorId` null: the worker. */
export async function generateDailySummary(organizationId: string, opts: { actorId: string | null; today?: Date; email?: boolean }): Promise<{ id: string; emailed: number }> {
  const today = opts.today ?? todayInTimeZone(MARRAKECH_TIMEZONE);
  const [facts, org] = await Promise.all([dailyFacts(organizationId, today), db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true } })]);
  const { value, usageId } = await askAi({
    organizationId,
    actorId: opts.actorId,
    kind: "DAILY_SUMMARY",
    target: { type: "organization", id: organizationId },
    // Homes' names are the only free texts: redacted like everything else (an address typed in a title).
    build: (r) => ({
      maxTokens: 800,
      temperature: 0.3,
      messages: dailySummaryMessages(
        { ...facts, arrivals: facts.arrivals.map((a) => ({ ...a, home: r.redact(a.home) })), departures: facts.departures.map((d) => ({ ...d, home: r.redact(d.home) })), tickets: { ...facts.tickets, urgentTitles: facts.tickets.urgentTitles.map((t) => r.redact(t)) } },
        org.name,
      ),
    }),
    parse: (answer, r) => parseSummary(r.restore(answer)),
  });
  const row = await db.aiDailySummary.upsert({
    where: { organizationId_day: { organizationId, day: today } },
    create: { organizationId, day: today, text: value, facts: facts as object, usageId },
    update: { text: value, facts: facts as object, usageId, createdAt: new Date() },
    select: { id: true, emailedAt: true },
  });
  let emailed = 0;
  if (opts.email && !row.emailedAt) {
    const admins = await db.user.findMany({ where: { organizationId, role: "ADMIN", deactivatedAt: null }, select: { name: true, email: true } });
    for (const a of admins) {
      const r = await notifier().send({ kind: "ai_daily_summary", to: { email: a.email, name: a.name }, subject: `${org.name} : résumé du ${facts.date}`, text: `${value}\n\n— Résumé écrit par l'IA à partir des chiffres de l'application, à vérifier dans le tableau de bord.`, channels: ["email"] });
      if (r.delivered) emailed++;
    }
    if (emailed) await db.aiDailySummary.update({ where: { id: row.id }, data: { emailedAt: new Date() } });
  }
  return { id: row.id, emailed };
}

/** « Régénérer » from the dashboard (associés). */
export async function regenerateDailySummary(actor: Authorized): Promise<void> {
  await generateDailySummary(actor.organizationId, { actorId: actor.user.id });
}

export async function todaySummary(organizationId: string, today = todayInTimeZone(MARRAKECH_TIMEZONE)) {
  return db.aiDailySummary.findUnique({ where: { organizationId_day: { organizationId, day: today } }, select: { text: true, createdAt: true, emailedAt: true } });
}

/** The worker's job: every organization with the summary on. One failing doesn't stop the others. */
export async function runDailySummaries(now = Date.now()): Promise<{ organizations: number; written: number; emailed: number; failed: number }> {
  const today = todayInTimeZone(MARRAKECH_TIMEZONE, now);
  const orgs = await db.aiSettings.findMany({ where: { dailySummary: true, noticeAcceptedAt: { not: null } }, select: { organizationId: true, dailySummaryEmail: true } });
  let written = 0;
  let emailed = 0;
  let failed = 0;
  for (const o of orgs) {
    const available = await aiAvailability(o.organizationId, "dailySummary");
    if (!available.ok) continue;
    try {
      const r = await generateDailySummary(o.organizationId, { actorId: null, today, email: o.dailySummaryEmail });
      written++;
      emailed += r.emailed;
    } catch (e) {
      failed++;
      console.error(`[ai-daily-summary] ${o.organizationId}: ${e instanceof AppError ? e.code : (e as Error).message}`);
    }
  }
  return { organizations: orgs.length, written, emailed, failed };
}
