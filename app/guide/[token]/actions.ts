"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { formValues } from "@/lib/guide/form";
import { DEFAULT_GUEST_LOCALE, matchLocale } from "@/lib/i18n/locales";
import { fill, messages } from "@/lib/i18n/messages";
import { createGuestRequest } from "@/lib/server/concierge/guest";
import { submitGuideReview } from "@/lib/server/guide/review";
import { clientKey } from "@/lib/server/rate-limit";
import { redirect } from "next/navigation";
import { ID_RE } from "@/lib/ids";
import { AppError } from "@/lib/server/errors";
import { siteOrigin } from "@/lib/server/guest-locale";
import { startServiceCheckout } from "@/lib/server/payments/checkout";

/**
 * The guest's service request from the welcome guide (Lot 4b), no account: the guide link's token is the key, and
 * everything is checked again on the server (lib/server/concierge/guest.ts: the link, the stay window, the service of
 * the link's organization, the lead time, the rate limits). Messages come back in the guest's language.
 */

export interface GuestRequestState {
  ok?: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  /** The submission's values, to put back in the form after an error. */
  values?: Record<string, string>;
  optionIds?: string[];
  message?: string;
}

const FIELD_OF: Record<string, string> = { outsideStay: "date", tooSoon: "date", past: "date" };

export async function requestServiceAction(token: string, _prev: GuestRequestState, form: FormData): Promise<GuestRequestState> {
  const values = formValues(form);
  const optionIds = form.getAll("options").filter((v): v is string => typeof v === "string");
  const locale = matchLocale(values.lang) ?? DEFAULT_GUEST_LOCALE;
  const m = messages(locale).services;
  const result = await createGuestRequest(token, values, optionIds, { locale, client: clientKey(await headers()) });
  if (result.ok) {
    refresh();
    return { ok: true, message: `${m.form.sent} ${fill(m.reference, { ref: result.reference })}` };
  }
  if (result.code !== "form") return { error: m.errors[result.code], values, optionIds };
  const fieldErrors: Record<string, string> = {};
  for (const code of Object.keys(result.errors) as (keyof typeof m.errors)[]) {
    fieldErrors[FIELD_OF[code] ?? code] = fill(m.errors[code], { hours: result.leadTimeHours ?? 0 });
  }
  return { error: m.errors.form, fieldErrors, values, optionIds };
}

export interface GuestReviewState {
  ok?: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  values?: Record<string, string>;
  message?: string;
}

/**
 * The guest's review from the guide after the departure (Lot 9b): rating and optional comment, no account; the server
 * checks the link, the moment (after the check-out time), the limits and that the stay has no review yet
 * (lib/server/guide/review.ts). Messages in the guest's language.
 */
export async function submitGuideReviewAction(token: string, _prev: GuestReviewState, form: FormData): Promise<GuestReviewState> {
  const values = formValues(form);
  const locale = matchLocale(values.lang) ?? DEFAULT_GUEST_LOCALE;
  const m = messages(locale).review;
  const result = await submitGuideReview(token, values, { locale, client: clientKey(await headers()) });
  if (result.ok) {
    refresh();
    return { ok: true, message: m.thanks };
  }
  if (result.code !== "form") return { error: m.errors[result.code], values };
  const fieldErrors: Record<string, string> = {};
  for (const code of Object.keys(result.errors) as (keyof typeof result.errors)[]) fieldErrors[code] = m.errors[code];
  return { error: m.errors.form, fieldErrors, values };
}

/**
 * V2-1: « Payer en ligne » on a confirmed request of the guide (no account: the guide link's token is the key; the
 * request must be this stay's, confirmed, its price final, unpaid). Redirects to the provider's page.
 */
export async function payServiceAction(token: string, requestId: string): Promise<{ error: string }> {
  let url: string;
  try {
    if (typeof requestId !== "string" || !ID_RE.test(requestId)) return { error: "NOT_FOUND" };
    url = (await startServiceCheckout(token, requestId, { baseUrl: await siteOrigin(), client: clientKey(await headers()) })).redirectUrl;
  } catch (e) {
    if (e instanceof AppError) return { error: e.code };
    throw e;
  }
  redirect(url);
}
