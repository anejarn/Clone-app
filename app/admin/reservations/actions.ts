"use server";

import { localizeFieldErrors } from "@/lib/i18n/staff/fields";
import { requestStaffLocale } from "@/lib/server/request-locale";

import { refresh, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import {
  ENTRY_KINDS,
  entryFormValues,
  parseEntryForm,
  parseRescheduleForm,
  type EntryFieldErrors,
  type EntryKind,
  type EntryValues,
} from "@/lib/admin/booking-form";
import { BOOKING_ENTRY_PATH } from "@/lib/admin/sections";
import { TAGS } from "@/lib/data/repo";
import { cancelStaffBooking, createStaffEntry, rescheduleStaffBooking } from "@/lib/server/admin/bookings";
import { sendGuideOnBooking } from "@/lib/server/guide/send";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { ID_RE } from "@/lib/server/schemas";
import { staffMessages } from "@/lib/i18n/staff";

/**
 * Réservations: typing a booking or an owner block, changing its dates, cancelling it. ADMIN only (the roles of
 * BOOKING_ENTRY_PATH, lib/admin/sections.ts): agents read the calendar and the bookings but don't write them. Every
 * action checks the session, the role and double authentification again (requireAdminAction), and only touches the
 * caller's organization: ids come from the browser and are looked up within it (404 otherwise). Rules, overlaps and
 * audit trail: lib/server/admin/bookings.ts.
 */

export interface EntryState {
  error?: string;
  fieldErrors?: EntryFieldErrors;
  /** The submitted values, to refill the form after an error. */
  values?: EntryValues;
}

export interface BookingActionState {
  error?: string;
  fieldErrors?: EntryFieldErrors;
  message?: string;
}

/** The flash messages in the member's language (lib/i18n/staff `bookings.act`). */
const texts = (access: { user: { locale?: Parameters<typeof staffMessages>[0] } }) => staffMessages(access.user.locale).bookings.act;

/** Refusals and rule violations become a message for the form; anything else is a real error. */
function failure(e: unknown): { error: string } {
  if (e instanceof AppError) return { error: e.message };
  throw e;
}

/** The public site's availability (cached search and listing pages) follows every booking change. */
function changed() {
  updateTag(TAGS.availability);
}

export async function createEntryAction(kind: EntryKind, _prev: EntryState, form: FormData): Promise<EntryState> {
  const access = await requireAdminAction(BOOKING_ENTRY_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ENTRY_KINDS.includes(kind)) return { error: t.unknownKind };
  const values = entryFormValues(form);
  const parsed = parseEntryForm(kind, values);
  if (!parsed.ok) return { error: t.fixFields, fieldErrors: localizeFieldErrors(parsed.fieldErrors, requestStaffLocale()), values };
  let id: string;
  try {
    ({ id } = await createStaffEntry(access, parsed.entry));
  } catch (e) {
    return { ...failure(e), values };
  }
  // V2-3: a direct booking with the guest's e-mail gets its welcome guide at once (when a provider is configured).
  if (kind === "directe") await sendGuideOnBooking(access.organizationId, id);
  changed();
  redirect(`/admin/reservations/${id}?cree=${kind}`);
}

export async function rescheduleBookingAction(bookingId: string, _prev: BookingActionState, form: FormData): Promise<BookingActionState> {
  const access = await requireAdminAction(BOOKING_ENTRY_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (typeof bookingId !== "string" || !ID_RE.test(bookingId)) return { error: t.notFound };
  const parsed = parseRescheduleForm(entryFormValues(form));
  if (!parsed.ok) return { error: t.fixFields, fieldErrors: localizeFieldErrors(parsed.fieldErrors, requestStaffLocale()) };
  try {
    await rescheduleStaffBooking(access, bookingId, parsed.input);
  } catch (e) {
    return failure(e);
  }
  changed();
  refresh();
  return { message: t.datesChanged };
}

export async function cancelBookingAction(bookingId: string, _prev: BookingActionState, form: FormData): Promise<BookingActionState> {
  const access = await requireAdminAction(BOOKING_ENTRY_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (typeof bookingId !== "string" || !ID_RE.test(bookingId)) return { error: t.notFound };
  if (form.get("confirm") !== "on") return { error: t.confirm };
  let source: string;
  try {
    ({ source } = await cancelStaffBooking(access, bookingId));
  } catch (e) {
    return failure(e);
  }
  changed();
  refresh();
  return {
    message:
      source === "OWNER"
        ? t.lifted
        : source === "DIRECT"
          ? t.cancelledDirect
          : t.cancelledPlatform,
  };
}
