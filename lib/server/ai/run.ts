import "server-only";
import { AiError, aiProvider, type CompletionRequest } from "@/lib/ai";
import { costMicroUsd } from "@/lib/ai/models";
import { Redactor, type KnownSecrets } from "@/lib/ai/redact";
import type { AiKindKey } from "@/lib/ai/types";
import type { AiUsageStatus } from "@/lib/generated/prisma/enums";
import { db } from "../db";
import { AppError } from "../errors";
import { aiAvailability, FEATURE_OF_KIND, unavailableError, type AiSettingsView } from "./settings";

/**
 * One AI request (Lot 13), the same way for every feature:
 * 1. available? provider configured, notice accepted, feature on (else « IA non configurée » / « désactivée »);
 * 2. quota: under the advisory lock of the organization, this month's requests and tokens are counted and a PENDING
 *    row is reserved in ai_usage (the journal) — over the quota, a REFUSED row and nothing is sent;
 * 3. the feature builds its messages from texts passed through a Redactor (lib/ai/redact.ts); a last pass redacts
 *    every outgoing message again, and the request is refused if a known value is still there;
 * 4. the provider is called (timeouts and retries in the provider); the answer is parsed with the values restored;
 * 5. the row gets the tokens, the real cost, the number of values redacted and the duration (OK), or the error code.
 * The journal holds who, what kind, about what (target), tokens and cost: never a text sent or received.
 */

export interface AiCall<T> {
  organizationId: string;
  /** Null: the worker. */
  actorId: string | null;
  kind: AiKindKey;
  target?: { type: string; id: string };
  known?: KnownSecrets;
  /** The request, built from texts passed through `r.redact()`. */
  build: (r: Redactor, settings: AiSettingsView) => Omit<CompletionRequest, "kind" | "model">;
  /** The provider's answer → the feature's value; `r.restore()` puts the redacted values back. */
  parse: (answer: string, r: Redactor) => T;
}

export interface MonthUsage {
  requests: number;
  tokens: number;
  costMicroUsd: number;
}

/** First instant of the month (UTC: Marrakech is on UTC+0). */
export function monthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

const COUNTED: AiUsageStatus[] = ["PENDING", "OK", "ERROR"];

export async function monthUsage(organizationId: string, now = new Date(), client: Pick<typeof db, "aiUsage"> = db): Promise<MonthUsage> {
  const agg = await client.aiUsage.aggregate({
    where: { organizationId, createdAt: { gte: monthStart(now) }, status: { in: COUNTED } },
    _count: { _all: true },
    _sum: { promptTokens: true, completionTokens: true, costMicroUsd: true },
  });
  return { requests: agg._count._all, tokens: (agg._sum.promptTokens ?? 0) + (agg._sum.completionTokens ?? 0), costMicroUsd: agg._sum.costMicroUsd ?? 0 };
}

export const QUOTA_MESSAGE = "Quota d'IA du mois atteint pour votre organisation : un associé peut le relever dans Paramètres → IA, sinon faites-le à la main.";

export async function askAi<T>(call: AiCall<T>): Promise<{ value: T; usageId: string }> {
  const { organizationId, kind } = call;
  const available = await aiAvailability(organizationId, FEATURE_OF_KIND[kind]);
  if (!available.ok) throw unavailableError(available.reason);
  const settings = available.settings;
  const provider = aiProvider();
  const model = settings.model ?? provider.defaultModel;
  const base = { organizationId, kind, actorId: call.actorId, targetType: call.target?.type ?? null, targetId: call.target?.id ?? null, provider: provider.name, model };

  const reserved = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('sigma.ai'), hashtext(${organizationId}))`;
    const used = await monthUsage(organizationId, new Date(), tx);
    if (used.requests >= settings.monthlyRequestQuota || used.tokens >= settings.monthlyTokenQuota) return null;
    return (await tx.aiUsage.create({ data: { ...base, status: "PENDING" }, select: { id: true } })).id;
  });
  if (!reserved) {
    await db.aiUsage.create({ data: { ...base, status: "REFUSED", errorCode: "QUOTA" } });
    throw new AppError(429, "AI_QUOTA", QUOTA_MESSAGE);
  }

  const started = Date.now();
  const r = new Redactor(call.known);
  const fail = async (code: string) => {
    await db.aiUsage.update({ where: { id: reserved }, data: { status: "ERROR", errorCode: code.slice(0, 40), durationMs: Date.now() - started, redactions: r.count } });
  };
  let request: CompletionRequest;
  try {
    const built = call.build(r, settings);
    // Last pass on everything that leaves: idempotent on the placeholders already there.
    const messages = built.messages.map((m) => ({ role: m.role, content: r.redact(m.content) }));
    if (messages.some((m) => r.leaks(m.content))) throw new AiError("BAD_REQUEST", "Donnée sensible détectée dans la requête.");
    request = { ...built, messages, kind, model };
  } catch (e) {
    await fail(e instanceof AiError ? e.code : "BUILD");
    throw e instanceof AiError ? new AppError(422, "AI_BUILD", "Requête d'IA impossible : faites-le à la main.") : e;
  }

  let answer;
  try {
    answer = await provider.complete(request);
  } catch (e) {
    await fail(e instanceof AiError ? e.code : "PROVIDER");
    console.error(`[ai] ${kind} ${organizationId}: ${(e as Error).message}`);
    throw new AppError(502, "AI_ERROR", e instanceof AiError && e.code === "NOT_CONFIGURED" ? "IA non configurée." : "Le service d'IA n'a pas répondu correctement : réessayez plus tard ou faites-le à la main.");
  }
  const usage = { promptTokens: answer.usage.promptTokens, cachedTokens: answer.usage.cachedTokens, completionTokens: answer.usage.completionTokens };
  const done = { ...usage, costMicroUsd: costMicroUsd(answer.model || model, usage), redactions: r.count, durationMs: Date.now() - started, model: answer.model || model };
  let value: T;
  try {
    value = call.parse(answer.text, r);
  } catch (e) {
    // The tokens were used all the same: they count.
    await db.aiUsage.update({ where: { id: reserved }, data: { ...done, status: "ERROR", errorCode: e instanceof AiError ? e.code : "PARSE" } });
    throw new AppError(502, "AI_ERROR", "Réponse de l'IA inutilisable : réessayez ou faites-le à la main.");
  }
  await db.aiUsage.update({ where: { id: reserved }, data: { ...done, status: "OK" } });
  return { value, usageId: reserved };
}
