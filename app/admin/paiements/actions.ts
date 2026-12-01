"use server";

import { refresh } from "next/cache";
import { PAYMENTS_PATH } from "@/lib/admin/sections";
import { fill, staffMessages } from "@/lib/i18n/staff";
import { dirhamsToCentimes } from "@/lib/money";
import { POLICIES, type PolicyKey } from "@/lib/payments/cancellation";
import { MODES, parseSettingsForm, type ModeKey } from "@/lib/payments/settings";
import { str, type FormState } from "@/lib/quality/form-state";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { refundPaymentAsAdmin } from "@/lib/server/payments/refunds";
import { savePaymentSettings, setListingPaymentRule } from "@/lib/server/payments/settings";
import { ID_RE } from "@/lib/server/schemas";

/**
 * Paiements (V2-1), associés only: refund a payment (any amount up to what remains refundable, with a reason), the
 * organization's parameters, a home's rules. Every action checks the session, the role and double authentification again
 * (requireAdminAction) and only touches the caller's organization (« introuvable » otherwise); every write is audited.
 */

const texts = (a: { user: { locale?: Parameters<typeof staffMessages>[0] } }) => staffMessages(a.user.locale).payments;
const bad = (e: unknown): FormState => {
  if (e instanceof AppError) return { error: e.message };
  throw e;
};

export async function refundAction(paymentId: string, prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(PAYMENTS_PATH).catch(bad);
  if (!("organizationId" in a)) return a;
  const t = texts(a).detail;
  if (typeof paymentId !== "string" || !ID_RE.test(paymentId)) return { error: t.notFound };
  const amount = dirhamsToCentimes(str(form.get("amount")));
  if (amount === null || amount <= 0) return { error: fill(texts(a).settings.fix, { fields: t.refundAmount }) };
  try {
    const r = await refundPaymentAsAdmin(a, paymentId, amount, str(form.get("reason")));
    refresh();
    if (r.status === "FAILED") return { error: t.refundFailed };
    return { message: r.status === "PENDING" ? t.refundPending : t.refundDone, saved: (prev.saved ?? 0) + 1 };
  } catch (e) {
    return bad(e);
  }
}

export async function saveSettingsAction(prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(PAYMENTS_PATH).catch(bad);
  if (!("organizationId" in a)) return a;
  const t = texts(a).settings;
  const parsed = parseSettingsForm(
    (k) => str(form.get(k)),
    (k) => form.getAll(k).map((v) => str(v)),
  );
  if (!parsed.ok) {
    const label = (f: string): string => {
      if (f.startsWith("tiers.")) return fill(t.tiers, { policy: texts(a).policy[f.slice(6) as PolicyKey] });
      const map: Record<string, string> = { depositBps: t.depositPercent, balanceDueDays: t.balanceDueDays, feeBps: t.feePercent, feeFixedCents: t.feeFixed, checkoutMinutes: t.checkoutMinutes, balanceReminderDays: t.balanceReminderDays, receiptPrefix: t.receiptPrefix, bookingMode: t.bookingMode, cancellationDefault: t.cancellationDefault };
      return map[f] ?? f;
    };
    return { error: fill(t.fix, { fields: parsed.fields.map(label).join(", ") }) };
  }
  await savePaymentSettings(a, parsed.values);
  refresh();
  return { message: t.saved, saved: (prev.saved ?? 0) + 1 };
}

export async function saveListingRuleAction(listingId: string, prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(PAYMENTS_PATH).catch(bad);
  if (!("organizationId" in a)) return a;
  const t = texts(a).settings;
  if (typeof listingId !== "string" || !ID_RE.test(listingId)) return { error: staffMessages(a.user.locale).payments.detail.notFound };
  const mode = str(form.get("mode"));
  const policy = str(form.get("policy"));
  if ((mode && !MODES.includes(mode as ModeKey)) || (policy && !POLICIES.includes(policy as PolicyKey))) return { error: fill(t.fix, { fields: `${t.listingCols.mode}, ${t.listingCols.policy}` }) };
  try {
    await setListingPaymentRule(a, listingId, (mode || null) as ModeKey | null, (policy || null) as PolicyKey | null);
  } catch (e) {
    return bad(e);
  }
  refresh();
  return { message: t.listingSaved, saved: (prev.saved ?? 0) + 1 };
}
