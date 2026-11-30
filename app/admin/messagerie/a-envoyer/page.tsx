import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { SourceBadge } from "@/components/admin/bookings/SourceBadge";
import { ManualSend, UpcomingActions } from "@/components/admin/messaging/MessagingPanels";
import { MessagingTabs } from "@/components/admin/messaging/MessagingTabs";
import { fill, plural, staffDate, staffDateTime, staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { toSendList } from "@/lib/server/messaging/auto";
import { unreadCount } from "@/lib/server/messaging/inbox";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Messages à envoyer");


/**
 * « À envoyer » (Lot 8, associés): the messages no provider can deliver — the automatic messages that are due and the
 * team's replies —, each with one click to WhatsApp (wa.me), the mailbox (mailto:) or the clipboard, then « Marquer
 * envoyé »; and the automatic messages planned in the next three days (« Préparer maintenant », « Ne pas envoyer »).
 */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const access = await requireAdminPage("/admin/messagerie");
  const [{ waiting, upcoming }, unread] = await Promise.all([toSendList(access), unreadCount(access.organizationId)]);
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale);
  const ms = t.messaging;
  const s = ms.toSend;
  const day = (iso: string) => staffDate(new Date(`${iso}T00:00:00Z`), locale);

  return (
    <AdminPage title={t.titles["Messages à envoyer"]} intro={s.intro} locale={locale}>
      <MessagingTabs current="send" toSend={waiting.length} unread={unread} t={ms.tabs} locale={locale} />
      <section aria-labelledby="waiting-title">
        <h2 id="waiting-title" className="text-title-m font-semibold">
          {s.now}
        </h2>
        <p className="mt-1 text-ink-muted" data-testid="to-send-count">
          {plural(s.count, waiting.length, locale)}
        </p>
        {waiting.length === 0 ? (
          <p className="mt-3 rounded-lg border border-line bg-white p-5 text-ink-muted">{s.nothing}</p>
        ) : (
          <ul className="mt-3 space-y-4">
            {waiting.map((m) => (
              <li key={m.id} className="rounded-lg border border-line bg-white p-4" data-testid="to-send" data-trigger={m.auto?.trigger ?? ""} data-booking={m.booking?.id ?? ""}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <Link href={`/admin/messagerie/${m.conversationId}`} className="font-semibold hover:underline">
                      {m.guestName ?? t.common.guest}
                    </Link>
                    <p className="text-caption text-ink-muted">
                      {m.listingTitle ?? ms.noListing}
                      {m.booking && fill(ms.stay, { from: day(m.booking.checkIn), to: day(m.booking.checkOut) })}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-caption">
                    {m.booking && <SourceBadge source={m.booking.source} label={t.bookings.source[m.booking.source]} />}
                    <span className="rounded-pill border border-line px-2 py-0.5">{ms.channel[m.channel]}</span>
                    <span>{m.auto ? fill(s.automatic, { trigger: t.bookings.autoTrigger[m.auto.trigger] }) : s.teamReply}</span>
                    {m.deliveryStatus === "FAILED" && <span className="font-semibold text-error">{ms.delivery.FAILED}</span>}
                    <time dateTime={m.createdAt} className="text-ink-muted">
                      {staffDateTime(new Date(m.createdAt), locale)}
                    </time>
                  </div>
                </div>
                {m.subject && <p className="mt-2 font-semibold">{m.subject}</p>}
                <p className="mt-2 whitespace-pre-wrap break-words rounded-sm bg-surface-2 p-3 text-caption" data-testid="to-send-text">
                  {m.text}
                </p>
                {m.auto && m.auto.missing.length > 0 && <p className="mt-1 text-caption text-error">{fill(s.missing, { fields: m.auto.missing.join(", ") })}</p>}
                <ManualSend messageId={m.id} channel={m.channel} links={m.links} text={m.text} t={ms.panels.manual} channelLabel={ms.channel[m.channel]} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="upcoming-title" className="mt-10">
        <h2 id="upcoming-title" className="text-title-m font-semibold">
          {s.upcoming}
        </h2>
        <p className="mt-1 text-ink-muted">{s.upcomingText}</p>
        {upcoming.length === 0 ? (
          <p className="mt-3 rounded-lg border border-line bg-white p-5 text-ink-muted">{s.noUpcoming}</p>
        ) : (
          <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
            {upcoming.map((a) => (
              <li key={a.id} className="flex flex-col gap-2 p-3 md:flex-row md:items-center md:justify-between md:px-4" data-testid="upcoming" data-trigger={a.trigger} data-booking={a.bookingId}>
                <div>
                  <p className="font-semibold">
                    {t.bookings.autoTrigger[a.trigger]} · {a.due ? s.dueNow : staffDateTime(new Date(a.scheduledAt), locale)}
                  </p>
                  <p className="text-caption text-ink-muted">
                    <Link href={`/admin/reservations/${a.bookingId}`} className="underline underline-offset-2">
                      {a.guestName ?? t.common.guest}
                    </Link>{" "}
                    · {a.listingTitle}
                    {fill(ms.stay, { from: day(a.checkIn), to: day(a.checkOut) })}
                  </p>
                </div>
                <UpcomingActions autoMessageId={a.id} t={ms.panels.upcoming} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </AdminPage>
  );
}
