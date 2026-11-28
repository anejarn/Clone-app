import "server-only";
import type { AiKind } from "@/lib/generated/prisma/enums";
import { db } from "../db";
import { monthStart, monthUsage } from "./run";

/** Paramètres → IA: this month's use and cost by kind, and the latest requests of the journal (no text, ever). */
export async function aiUsageOverview(organizationId: string, now = new Date()) {
  const since = monthStart(now);
  const [month, byKind, recent] = await Promise.all([
    monthUsage(organizationId, now),
    db.aiUsage.groupBy({
      by: ["kind"],
      where: { organizationId, createdAt: { gte: since }, status: { in: ["PENDING", "OK", "ERROR"] } },
      _count: { _all: true },
      _sum: { promptTokens: true, completionTokens: true, costMicroUsd: true },
    }),
    db.aiUsage.findMany({
      where: { organizationId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 30,
      select: { id: true, kind: true, status: true, actorId: true, targetType: true, provider: true, model: true, promptTokens: true, completionTokens: true, costMicroUsd: true, redactions: true, durationMs: true, errorCode: true, createdAt: true },
    }),
  ]);
  const ids = [...new Set(recent.map((r) => r.actorId).filter((x): x is string => !!x))];
  const names = new Map((ids.length ? await db.user.findMany({ where: { id: { in: ids }, organizationId }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  return {
    month,
    byKind: byKind.map((k) => ({ kind: k.kind as AiKind, requests: k._count._all, tokens: (k._sum.promptTokens ?? 0) + (k._sum.completionTokens ?? 0), costMicroUsd: k._sum.costMicroUsd ?? 0 })),
    recent: recent.map((r) => ({ ...r, actor: r.actorId ? (names.get(r.actorId) ?? "Ancien membre") : "Système (worker)" })),
  };
}
