import "server-only";
import { formatDate } from "@/lib/format";
import { DEFAULT_GUEST_LOCALE, matchLocale } from "@/lib/i18n/locales";
import { fill, messages } from "@/lib/i18n/messages";
import { pickTranslated } from "@/lib/i18n/localized";
import { stayGuideLink } from "@/lib/messaging/auto";
import { notifier, type Notifier } from "@/lib/notifications";
import { recordAudit } from "../audit";
import { db } from "../db";
import { runInOrganization } from "../db-scope";

/**
 * V2-3: the welcome guide sent as soon as a DIRECT booking is confirmed (site booking, or a direct booking typed by the
 * team with the guest's e-mail), through the existing notifier (lib/notifications: Brevo when configured, otherwise
 * nothing is sent and the team shares the link by hand from the booking's page), in the booking's language
 * (bookings.guestLocale, else French). The guide link is the stay's (issued now if it has none; never re-issued when an
 * associé revoked it). Access codes are never in the e-mail: they show in the guide during the stay only. Audited
 * (`guide.sent_on_booking`, delivered or not, never the address). Never throws: a failure must not undo the booking.
 */
export async function sendGuideOnBooking(organizationId: string, bookingId: string, n: Notifier = notifier()): Promise<{ sent: boolean; reason?: string }> {
  try {
    return await runInOrganization(organizationId, async () => {
      const b = await db.booking.findFirst({
        where: { id: bookingId, organizationId, source: "DIRECT", status: "CONFIRMED" },
        select: {
          guestLocale: true,
          guestEmail: true,
          guestName: true,
          checkIn: true,
          checkOut: true,
          guest: { select: { email: true, name: true } },
          listing: { select: { title: true, titleTranslations: true } },
          organization: { select: { name: true } },
        },
      });
      if (!b) return { sent: false, reason: "NOT_FOUND" };
      const email = b.guest?.email ?? b.guestEmail;
      if (!email) return { sent: false, reason: "NO_EMAIL" };
      const locale = matchLocale(b.guestLocale) ?? DEFAULT_GUEST_LOCALE;
      const link = await db.$transaction((tx) => stayGuideLink(tx, organizationId, bookingId, locale));
      if (!link) return { sent: false, reason: "NO_LINK" };
      const m = messages(locale).guideMail;
      const listing = pickTranslated(b.listing.title, b.listing.titleTranslations, locale).text;
      const name = (b.guest?.name ?? b.guestName ?? "").trim().split(/\s+/)[0] ?? "";
      const vars = { name, listing, from: formatDate(b.checkIn), to: formatDate(b.checkOut), link, organization: b.organization.name };
      const r = await n.send({ kind: "guide", to: { email, name: b.guest?.name ?? b.guestName }, subject: fill(m.subject, vars), text: fill(m.text, vars).replace(/\s+,/, ","), channels: ["email"] });
      await recordAudit(db, { organizationId, actorId: null, action: "guide.sent_on_booking", targetType: "booking", targetId: bookingId, details: { delivered: r.delivered, locale } });
      return r.delivered ? { sent: true } : { sent: false, reason: "NO_PROVIDER" };
    });
  } catch (e) {
    console.error(`[guide] booking ${bookingId}: ${(e as Error).message}`);
    return { sent: false, reason: "ERROR" };
  }
}
