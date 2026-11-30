"use server";

import { staffMessages } from "@/lib/i18n/staff";
import { refresh } from "next/cache";
import { SETTINGS_PATH } from "@/lib/admin/sections";
import { isKnownModel } from "@/lib/ai/models";
import { intField, str, type FormState } from "@/lib/quality/form-state";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { regenerateDailySummary } from "@/lib/server/ai/summary";
import { AI_FEATURES, QUOTA_LIMITS, saveAiSettings } from "@/lib/server/ai/settings";

/**
 * Paramètres → IA (Lot 13), associés only: every action checks the session, the role and double authentification
 * again (requireAdminAction(SETTINGS_PATH)) and only touches the caller's organization (audited).
 */

const bad = (e: unknown): { error: string } => {
  if (e instanceof AppError) return { error: e.message };
  throw e;
};

/** The flash messages in the member's language (lib/i18n/staff `settings.act`). */
const texts = (a: { user: { locale?: Parameters<typeof staffMessages>[0] } }) => staffMessages(a.user.locale).settings.act;

export async function saveAiSettingsAction(prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(SETTINGS_PATH).catch(bad);
  if ("error" in a) return a;
  const t = texts(a);
  const requests = intField(form.get("monthlyRequestQuota"), 0, QUOTA_LIMITS.requests);
  const tokens = intField(form.get("monthlyTokenQuota"), 0, QUOTA_LIMITS.tokens);
  if (requests === null || tokens === null) return { error: t.badQuotas };
  const model = str(form.get("model")).trim();
  if (model && !isKnownModel(model)) return { error: t.unknownModel };
  const on = (k: string) => form.get(k) === "on";
  try {
    await saveAiSettings(a, {
      ...(Object.fromEntries(AI_FEATURES.map((f) => [f, on(f)])) as Record<(typeof AI_FEATURES)[number], boolean>),
      dailySummaryEmail: on("dailySummaryEmail"),
      monthlyRequestQuota: requests,
      monthlyTokenQuota: tokens,
      model: model || null,
      noticeAccepted: on("noticeAccepted"),
    });
  } catch (e) {
    return bad(e);
  }
  refresh();
  return { message: t.aiSaved, saved: (prev.saved ?? 0) + 1 };
}

/** « Régénérer le résumé du jour » (dashboard). */
export async function regenerateSummaryAction(prev: FormState): Promise<FormState> {
  const a = await requireAdminAction(SETTINGS_PATH).catch(bad);
  if ("error" in a) return a;
  const t = texts(a);
  try {
    await regenerateDailySummary(a);
  } catch (e) {
    return bad(e);
  }
  refresh();
  return { message: t.summaryWritten, saved: (prev.saved ?? 0) + 1 };
}
