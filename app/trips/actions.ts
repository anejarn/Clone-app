"use server";

import { refresh, updateTag } from "next/cache";
import { TAGS } from "@/lib/data/repo";
import { getCurrentUser } from "@/lib/server/auth";
import { cancelBooking } from "@/lib/server/bookings";
import { siteMessages } from "@/lib/i18n/site";
import { AppError } from "@/lib/server/errors";
import { guestLocale } from "@/lib/server/guest-locale";
import { publicOrgId } from "@/lib/server/org";
import { ID_RE } from "@/lib/server/schemas";

export async function cancelTrip(bookingId: string): Promise<{ error?: string }> {
  const user = await getCurrentUser();
  const locale = await guestLocale();
  const m = siteMessages(locale);
  if (!user) return { error: m.pages.trips.signIn };
  // Same answer as an unknown booking, without a query.
  if (typeof bookingId !== "string" || !ID_RE.test(bookingId)) return { error: m.pages.trips.notFound };
  try {
    await cancelBooking(await publicOrgId(), user.id, bookingId);
  } catch (e) {
    // The server's refusals are written in French; the other languages have one text per error code.
    if (e instanceof AppError) return { error: locale === "fr" ? e.message : e.code === "NOT_FOUND" ? m.pages.trips.notFound : ((m.ui.errors as Record<string, string>)[e.code] ?? m.ui.errors.fallback) };
    throw e;
  }
  updateTag(TAGS.availability);
  refresh();
  return {};
}
