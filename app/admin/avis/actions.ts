"use server";

import { staffMessages } from "@/lib/i18n/staff";
import { refresh } from "next/cache";
import { REVIEWS_PATH } from "@/lib/admin/sections";
import { todayInTimeZone } from "@/lib/dates";
import { formValues } from "@/lib/guide/form";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { parsePlatformReviewForm, parseReplyForm } from "@/lib/reviews/form";
import { addPlatformReview, deleteTypedReview, replyToReview } from "@/lib/server/admin/reviews";
import { draftReviewReply } from "@/lib/server/ai/reviews";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { ID_RE } from "@/lib/server/schemas";

/**
 * Avis (Lot 9b), associés only: every action checks the session, the role and double authentification again
 * (requireAdminAction(REVIEWS_PATH)) and touches only the caller's organization (lib/server/admin/reviews.ts, which
 * writes the audit trail).
 */

export interface ReviewFormState {
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  values?: Record<string, string>;
  saved?: number;
}

function failure(e: unknown): { error: string } {
  if (e instanceof AppError) return { error: e.message };
  throw e;
}



/** The flash messages in the member's language (lib/i18n/staff `reviews.act`). */
const texts = (a: { user: { locale?: Parameters<typeof staffMessages>[0] } }) => staffMessages(a.user.locale).reviews.act;

export async function addPlatformReviewAction(prev: ReviewFormState, form: FormData): Promise<ReviewFormState> {
  const a = await requireAdminAction(REVIEWS_PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  const values = formValues(form);
  const parsed = parsePlatformReviewForm(values, todayInTimeZone(MARRAKECH_TIMEZONE));
  if (!parsed.ok) return { error: t.fixFields, fieldErrors: parsed.fieldErrors, values };
  try {
    await addPlatformReview(a, parsed.input);
  } catch (e) {
    return { ...failure(e), values };
  }
  refresh();
  return { message: t.saved, saved: (prev.saved ?? 0) + 1 };
}

export async function replyReviewAction(reviewId: string, _prev: ReviewFormState, form: FormData): Promise<ReviewFormState> {
  const a = await requireAdminAction(REVIEWS_PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (typeof reviewId !== "string" || !ID_RE.test(reviewId)) return { error: t.notFound };
  const values = formValues(form);
  const parsed = parseReplyForm(values);
  if (!parsed.ok) return { error: parsed.error, values };
  try {
    await replyToReview(a, reviewId, parsed.reply);
  } catch (e) {
    return { ...failure(e), values };
  }
  refresh();
  return { message: t.replySaved };
}

export async function deleteReviewAction(reviewId: string): Promise<{ error?: string; message?: string }> {
  const a = await requireAdminAction(REVIEWS_PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (typeof reviewId !== "string" || !ID_RE.test(reviewId)) return { error: t.notFound };
  try {
    await deleteTypedReview(a, reviewId);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.deleted };
}

/** Lot 9 / 13c: an AI draft of the reply, returned to the form; nothing is saved until the associé saves the reply. */
export async function draftReviewReplyAction(reviewId: string): Promise<{ reply?: string; error?: string }> {
  const a = await requireAdminAction(REVIEWS_PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (typeof reviewId !== "string" || !ID_RE.test(reviewId)) return { error: t.notFound };
  try {
    return { reply: (await draftReviewReply(a, reviewId)).reply };
  } catch (e) {
    return failure(e);
  }
}
