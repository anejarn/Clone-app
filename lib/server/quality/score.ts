import "server-only";
import { addDays, isoDay } from "@/lib/admin/calendar";
import { todayInTimeZone } from "@/lib/dates";
import type { Prisma } from "@/lib/generated/prisma/client";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { notifier } from "@/lib/notifications";
import { cleaningOnTime, computeQualityScore, QUALITY_WINDOW_DAYS, shouldAlert, type QualityComponents, type QualityResult } from "@/lib/quality/score";
import { recordAudit } from "../audit";
import { db } from "../db";

/**
 * Quality score per home (Lot 11): the inputs of lib/quality/score.ts read from the database over the last
 * QUALITY_WINDOW_DAYS days (reviews of every source, breakdown reports, cleanings and their delays, finished
 * inspections), one snapshot a day per home (quality_scores) written by the worker's daily job, and the alert to the
 * associés when a home falls below the organization's threshold or drops (Organization.qualityAlertBelow,
 * qualityDropPoints) — audited, and listed on the Qualité page.
 */

export async function homeQuality(organizationId: string, listingId: string, today: Date = todayInTimeZone(MARRAKECH_TIMEZONE)): Promise<QualityResult> {
  const from = addDays(today, -QUALITY_WINDOW_DAYS);
  const [reviews, tickets, cleanings, checks, stays] = await Promise.all([
    db.review.findMany({ where: { organizationId, listingId, createdAt: { gte: from } }, select: { rating: true } }),
    db.ticket.findMany({ where: { organizationId, listingId, createdAt: { gte: from }, status: { not: "CANCELLED" } }, select: { priority: true } }),
    db.task.findMany({ where: { organizationId, listingId, type: "CLEANING", status: { not: "CANCELLED" }, scheduledDate: { gte: from, lt: today } }, select: { endsAt: true, completedAt: true } }),
    db.inspectionCheck.findMany({ where: { organizationId, inspection: { listingId, status: "DONE", completedAt: { gte: from } } }, select: { conforms: true } }),
    db.booking.count({ where: { organizationId, listingId, status: "CONFIRMED", channelBlock: false, source: { not: "OWNER" }, checkIn: { lt: today }, checkOut: { gt: from } } }),
  ]);
  return computeQualityScore({
    ratings: reviews.map((r) => r.rating),
    tickets,
    cleanings: cleanings.map((c) => ({ onTime: cleaningOnTime(c) })),
    inspectedRooms: checks.length,
    conformRooms: checks.filter((c) => c.conforms === true).length,
    hadStays: stays > 0,
  });
}

export interface ScoreView {
  listingId: string;
  listingTitle: string;
  score: number | null;
  previous: number | null;
  computedOn: string | null;
  components: QualityComponents | null;
  alerted: boolean;
}

/** Each home's latest score and the one before (Qualité page). */
export async function latestScores(organizationId: string): Promise<ScoreView[]> {
  const homes = await db.listing.findMany({ where: { organizationId, category: "HOME" }, select: { id: true, title: true }, orderBy: { title: "asc" } });
  const rows = await db.qualityScore.findMany({ where: { organizationId }, orderBy: [{ listingId: "asc" }, { computedOn: "desc" }], select: { listingId: true, score: true, computedOn: true, components: true, alerted: true } });
  const by = new Map<string, typeof rows>();
  for (const r of rows) {
    const list = by.get(r.listingId) ?? [];
    if (list.length < 2) list.push(r);
    by.set(r.listingId, list);
  }
  return homes.map((h) => {
    const [cur, prev] = by.get(h.id) ?? [];
    return { listingId: h.id, listingTitle: h.title, score: cur?.score ?? null, previous: prev?.score ?? null, computedOn: cur ? isoDay(cur.computedOn) : null, components: (cur?.components as unknown as QualityComponents) ?? null, alerted: cur?.alerted ?? false };
  });
}

/** Computes and stores today's score of every home of every organization (or one); alerts on drops. */
export async function runQualityScores(today: Date = todayInTimeZone(MARRAKECH_TIMEZONE), opts: { organizationId?: string } = {}): Promise<{ homes: number; alerts: number }> {
  const orgs = await db.organization.findMany({ where: opts.organizationId ? { id: opts.organizationId } : {}, select: { id: true, qualityAlertBelow: true, qualityDropPoints: true } });
  let homes = 0;
  let alerts = 0;
  for (const org of orgs) {
    const listings = await db.listing.findMany({ where: { organizationId: org.id, category: "HOME", status: "PUBLISHED" }, select: { id: true, title: true } });
    const lines: string[] = [];
    for (const l of listings) {
      const r = await homeQuality(org.id, l.id, today);
      if (r.score === null) continue;
      homes++;
      const prev = await db.qualityScore.findFirst({ where: { listingId: l.id, computedOn: { lt: today } }, orderBy: { computedOn: "desc" }, select: { score: true } });
      const reason = shouldAlert(prev?.score ?? null, r.score, { below: org.qualityAlertBelow, dropPoints: org.qualityDropPoints });
      await db.$transaction(async (tx) => {
        const row = await tx.qualityScore.upsert({
          where: { listingId_computedOn: { listingId: l.id, computedOn: today } },
          create: { organizationId: org.id, listingId: l.id, computedOn: today, score: r.score!, components: r.components as unknown as Prisma.InputJsonObject, alerted: !!reason },
          update: { score: r.score!, components: r.components as unknown as Prisma.InputJsonObject },
          select: { id: true, alerted: true },
        });
        if (reason && !row.alerted) await tx.qualityScore.update({ where: { id: row.id }, data: { alerted: true } });
        if (reason) await recordAudit(tx, { organizationId: org.id, actorId: null, action: "quality_score.alert", targetType: "quality_score", targetId: row.id, details: { listingId: l.id, score: r.score!, previous: prev?.score ?? null, reason } });
      });
      if (reason) {
        alerts++;
        lines.push(`- ${l.title} : ${r.score}/100${prev ? ` (avant : ${prev.score})` : ""}`);
      }
    }
    if (lines.length) {
      for (const u of await db.user.findMany({ where: { organizationId: org.id, role: "ADMIN", deactivatedAt: null }, select: { name: true, email: true, phone: true } })) {
        try {
          await notifier().send({ kind: "quality_alert", to: u, subject: `Sigma : score qualité en baisse (${lines.length})`, text: `Score qualité en baisse :\n${lines.join("\n")}\n\nOuvrez Qualité dans l'espace équipe.`, channels: ["email"] });
        } catch (e) {
          console.error(`quality notification failed: ${(e as Error).message}`);
        }
      }
    }
  }
  return { homes, alerts };
}
