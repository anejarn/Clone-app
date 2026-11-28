import "server-only";
import { aiProvider } from "@/lib/ai";
import { DEFAULT_MODEL, isKnownModel } from "@/lib/ai/models";
import type { AiKindKey } from "@/lib/ai/types";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";

/**
 * Paramètres → IA (Lot 13): each organization's switches, quotas and model. Without a row everything is off. A
 * feature is available when the provider is configured (DEEPSEEK_API_KEY), the associés acknowledged the
 * data-transfer notice and the feature is on (aiAvailability). Every change is audited.
 */

export const AI_FEATURES = ["listingText", "messageTranslation", "reviewReply", "dailySummary", "messageToTask"] as const;
export type AiFeature = (typeof AI_FEATURES)[number];

export const FEATURE_OF_KIND: Record<AiKindKey, AiFeature> = {
  LISTING_TEXT: "listingText",
  MESSAGE_TRANSLATION: "messageTranslation",
  REVIEW_REPLY: "reviewReply",
  DAILY_SUMMARY: "dailySummary",
  MESSAGE_TO_TASK: "messageToTask",
};

export const AI_FEATURE_LABEL: Record<AiFeature, string> = {
  listingText: "Rédaction et traduction des annonces",
  messageTranslation: "Traduction des messages de la messagerie",
  reviewReply: "Brouillons de réponse aux avis",
  dailySummary: "Résumé quotidien des associés",
  messageToTask: "Message voyageur → panne ou tâche",
};

export const QUOTA_LIMITS = { requests: 1_000_000, tokens: 1_000_000_000 } as const;

export interface AiSettingsView {
  listingText: boolean;
  messageTranslation: boolean;
  reviewReply: boolean;
  dailySummary: boolean;
  dailySummaryEmail: boolean;
  messageToTask: boolean;
  monthlyRequestQuota: number;
  monthlyTokenQuota: number;
  model: string | null;
  noticeAcceptedAt: Date | null;
}

export const DEFAULT_AI_SETTINGS: AiSettingsView = {
  listingText: false,
  messageTranslation: false,
  reviewReply: false,
  dailySummary: false,
  dailySummaryEmail: false,
  messageToTask: false,
  monthlyRequestQuota: 300,
  monthlyTokenQuota: 600_000,
  model: null,
  noticeAcceptedAt: null,
};

export async function getAiSettings(organizationId: string): Promise<AiSettingsView> {
  const row = await db.aiSettings.findUnique({ where: { organizationId } });
  if (!row) return { ...DEFAULT_AI_SETTINGS };
  const { listingText, messageTranslation, reviewReply, dailySummary, dailySummaryEmail, messageToTask, monthlyRequestQuota, monthlyTokenQuota, model, noticeAcceptedAt } = row;
  return { listingText, messageTranslation, reviewReply, dailySummary, dailySummaryEmail, messageToTask, monthlyRequestQuota, monthlyTokenQuota, model, noticeAcceptedAt };
}

export type AiUnavailable = "NOT_CONFIGURED" | "NOTICE" | "OFF";

/** Whether a feature can run for the organization, and why not. */
export async function aiAvailability(organizationId: string, feature: AiFeature): Promise<{ ok: true; settings: AiSettingsView } | { ok: false; reason: AiUnavailable }> {
  if (!aiProvider().configured) return { ok: false, reason: "NOT_CONFIGURED" };
  const settings = await getAiSettings(organizationId);
  if (!settings.noticeAcceptedAt) return { ok: false, reason: "NOTICE" };
  if (!settings[feature]) return { ok: false, reason: "OFF" };
  return { ok: true, settings };
}

export const UNAVAILABLE_MESSAGE: Record<AiUnavailable, string> = {
  NOT_CONFIGURED: "IA non configurée : la clé du fournisseur (DEEPSEEK_API_KEY) n'est pas installée sur le serveur.",
  NOTICE: "IA désactivée : un associé doit d'abord lire et accepter la notice de transfert de données (Paramètres → IA).",
  OFF: "Cette fonction d'IA est désactivée pour votre organisation (Paramètres → IA).",
};

export function unavailableError(reason: AiUnavailable): AppError {
  return new AppError(reason === "NOT_CONFIGURED" ? 503 : 409, reason === "NOT_CONFIGURED" ? "AI_NOT_CONFIGURED" : "AI_OFF", UNAVAILABLE_MESSAGE[reason]);
}

export interface AiSettingsInput {
  listingText: boolean;
  messageTranslation: boolean;
  reviewReply: boolean;
  dailySummary: boolean;
  dailySummaryEmail: boolean;
  messageToTask: boolean;
  monthlyRequestQuota: number;
  monthlyTokenQuota: number;
  model: string | null;
  /** Ticked « J'ai lu la notice » (needed before turning a feature on; kept once given, withdrawn when unticked). */
  noticeAccepted: boolean;
}

export async function saveAiSettings(actor: Authorized, input: AiSettingsInput): Promise<void> {
  const q = (n: number, max: number) => Number.isInteger(n) && n >= 0 && n <= max;
  if (!q(input.monthlyRequestQuota, QUOTA_LIMITS.requests) || !q(input.monthlyTokenQuota, QUOTA_LIMITS.tokens)) throw new AppError(422, "INVALID_QUOTA", "Quotas : nombres entiers positifs.");
  if (input.model !== null && !isKnownModel(input.model)) throw new AppError(422, "INVALID_MODEL", "Modèle inconnu.");
  const anyOn = AI_FEATURES.some((f) => input[f]);
  if (anyOn && !input.noticeAccepted) throw new AppError(422, "NOTICE_REQUIRED", "Lisez et acceptez la notice de transfert de données avant d'activer une fonction d'IA.");
  const organizationId = actor.organizationId;
  await db.$transaction(async (tx) => {
    const before = await tx.aiSettings.findUnique({ where: { organizationId } });
    const notice = input.noticeAccepted ? { noticeAcceptedAt: before?.noticeAcceptedAt ?? new Date(), noticeAcceptedById: before?.noticeAcceptedAt ? before.noticeAcceptedById : actor.user.id } : { noticeAcceptedAt: null, noticeAcceptedById: null };
    const data = {
      listingText: input.listingText,
      messageTranslation: input.messageTranslation,
      reviewReply: input.reviewReply,
      dailySummary: input.dailySummary,
      dailySummaryEmail: input.dailySummary && input.dailySummaryEmail,
      messageToTask: input.messageToTask,
      monthlyRequestQuota: input.monthlyRequestQuota,
      monthlyTokenQuota: input.monthlyTokenQuota,
      model: input.model === DEFAULT_MODEL ? null : input.model,
      ...notice,
    };
    await tx.aiSettings.upsert({ where: { organizationId }, create: { organizationId, ...data }, update: data });
    const { noticeAcceptedAt, noticeAcceptedById: _n, ...rest } = data;
    void _n;
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "ai.settings_updated", targetType: "organization", targetId: organizationId, details: { ...rest, notice: !!noticeAcceptedAt } });
  });
}
