"use server";

import { fill, staffMessages } from "@/lib/i18n/staff";
import { refresh } from "next/cache";
import { GUEST_FLAGS_PATH } from "@/lib/admin/sections";
import { todayInTimeZone } from "@/lib/dates";
import { formValues } from "@/lib/guide/form";
import { parseGuestFlagForm, parseRetentionDays } from "@/lib/guest-flags/form";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { createGuestFlag, deleteGuestFlag, eraseGuestFlags, setGuestFlagRetention } from "@/lib/server/admin/guest-flags";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { ID_RE } from "@/lib/server/schemas";

/**
 * Voyageurs signalés (Lot 9c), associés only: every action checks the session, the role and double authentification
 * again (requireAdminAction(GUEST_FLAGS_PATH)) and touches only the caller's organization
 * (lib/server/admin/guest-flags.ts, which writes the audit trail without any personal data).
 */

export interface GuestFlagFormState {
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

/** The flash messages in the member's language (lib/i18n/staff `guestFlags.act`). */
const texts = (a: { user: { locale?: Parameters<typeof staffMessages>[0] } }) => staffMessages(a.user.locale).guestFlags.act;

export async function createGuestFlagAction(bookingId: string, prev: GuestFlagFormState, form: FormData): Promise<GuestFlagFormState> {
  const a = await requireAdminAction(GUEST_FLAGS_PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (typeof bookingId !== "string" || !ID_RE.test(bookingId)) return { error: t.bookingNotFound };
  const values = formValues(form);
  // The stay's arrival bound is checked by createGuestFlag (with the booking of the caller's organization).
  const parsed = parseGuestFlagForm({ ...values, factual: String(form.get("factual") ?? "") }, { today: todayInTimeZone(MARRAKECH_TIMEZONE), earliest: new Date(0) });
  if (!parsed.ok) return { error: t.fixFields, fieldErrors: parsed.fieldErrors, values };
  try {
    await createGuestFlag(a, bookingId, parsed.input);
  } catch (e) {
    return { ...failure(e), values };
  }
  refresh();
  return { message: t.added, saved: (prev.saved ?? 0) + 1 };
}

export async function deleteGuestFlagAction(flagId: string): Promise<{ error?: string; message?: string }> {
  const a = await requireAdminAction(GUEST_FLAGS_PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (typeof flagId !== "string" || !ID_RE.test(flagId)) return { error: t.notFound };
  try {
    await deleteGuestFlag(a, flagId);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.deleted };
}

export async function eraseGuestFlagsAction(_prev: GuestFlagFormState, form: FormData): Promise<GuestFlagFormState> {
  const a = await requireAdminAction(GUEST_FLAGS_PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  const email = String(form.get("email") ?? "").trim().slice(0, 200) || null;
  const phone = String(form.get("phone") ?? "").trim().slice(0, 40) || null;
  try {
    const { deleted } = await eraseGuestFlags(a, { email, phone });
    refresh();
    // The e-mail and phone typed are never sent back nor kept.
    return { message: deleted ? fill(t.erased, { n: deleted }) : t.noneErased };
  } catch (e) {
    return failure(e);
  }
}

export async function setGuestFlagRetentionAction(_prev: GuestFlagFormState, form: FormData): Promise<GuestFlagFormState> {
  const a = await requireAdminAction(GUEST_FLAGS_PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  const parsed = parseRetentionDays(String(form.get("days") ?? ""));
  if (!parsed.ok) return { error: parsed.error };
  try {
    await setGuestFlagRetention(a, parsed.days);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.retentionSaved };
}
