import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { MessagingTabs } from "@/components/admin/messaging/MessagingTabs";
import { SourceBadge } from "@/components/admin/bookings/SourceBadge";
import { fill, plural, staffDate, staffDateTime, staffMessages } from "@/lib/i18n/staff";
import { CHANNEL_PARAM, CONVERSATION_STATUS_PARAM } from "@/lib/messaging/labels";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { toSendCount } from "@/lib/server/messaging/auto";
import { listConversations, unreadCount } from "@/lib/server/messaging/inbox";
import { ID_RE } from "@/lib/server/schemas";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Messagerie");

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");


/**
 * The unified inbox (Lot 8, associés): every conversation of the organization — WhatsApp, e-mail, the platforms'
 * messages received by e-mail —, most recent first, with filters (unread, channel, home, stay, person in charge,
 * status).
 */
export default function Page({ searchParams }: PageProps<"/admin/messagerie">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Search> }) {
  const access = await requireAdminPage("/admin/messagerie");
  const { organizationId } = access;
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale);
  const m = t.messaging;
  const day = (iso: string) => staffDate(new Date(`${iso}T00:00:00Z`), locale);
  const sp = await searchParams;
  const canal = Object.hasOwn(CHANNEL_PARAM, one(sp.canal)) ? one(sp.canal) : "";
  const statut = one(sp.statut) === "toutes" || Object.hasOwn(CONVERSATION_STATUS_PARAM, one(sp.statut)) ? one(sp.statut) : "";
  const bien = ID_RE.test(one(sp.bien)) ? one(sp.bien) : "";
  const reservation = ID_RE.test(one(sp.reservation)) ? one(sp.reservation) : "";
  const charge = one(sp.charge) === "personne" || ID_RE.test(one(sp.charge)) ? one(sp.charge) : "";
  const nonLues = one(sp.nonlues) === "1";
  const [{ items, truncated }, homes, admins, toSend, unread] = await Promise.all([
    listConversations(access, {
      unread: nonLues,
      channel: canal ? CHANNEL_PARAM[canal] : undefined,
      listingId: bien || undefined,
      bookingId: reservation || undefined,
      assignee: charge === "personne" ? "none" : charge || undefined,
      status: statut === "toutes" ? "ALL" : statut ? CONVERSATION_STATUS_PARAM[statut] : "ACTIVE",
    }),
    db.listing.findMany({ where: { organizationId, category: "HOME" }, orderBy: { title: "asc" }, select: { id: true, title: true } }),
    db.user.findMany({ where: { organizationId, role: "ADMIN", deactivatedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    toSendCount(organizationId),
    unreadCount(organizationId),
  ]);
  const field = "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 outline-none focus:border-ink focus:ring-1 focus:ring-ink";

  return (
    <AdminPage title={t.titles["Messagerie"]} intro={m.inbox.intro} locale={locale}>
      <MessagingTabs current="inbox" toSend={toSend} unread={unread} t={m.tabs} locale={locale} />
      <form method="get" role="search" aria-label={m.inbox.filterLabel} className="grid gap-3 rounded-lg border border-line bg-white p-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.4fr_1fr_auto_auto] lg:items-end">
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{m.inbox.status}</span>
          <select name="statut" defaultValue={statut} className={field}>
            <option value="">{m.inbox.activeOnly}</option>
            {Object.entries(CONVERSATION_STATUS_PARAM).map(([k, s]) => (
              <option key={k} value={k}>
                {m.status[s]}
              </option>
            ))}
            <option value="toutes">{m.inbox.allF}</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{m.inbox.channel}</span>
          <select name="canal" defaultValue={canal} className={field}>
            <option value="">{m.inbox.allM}</option>
            {Object.entries(CHANNEL_PARAM).map(([k, c]) => (
              <option key={k} value={k}>
                {m.channel[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{m.inbox.property}</span>
          <select name="bien" defaultValue={bien} className={field}>
            <option value="">{m.inbox.allM}</option>
            {homes.map((h) => (
              <option key={h.id} value={h.id}>
                {h.title}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{m.inbox.assignee}</span>
          <select name="charge" defaultValue={charge} className={field}>
            <option value="">{m.inbox.allM}</option>
            <option value="personne">{m.inbox.nobody}</option>
            {admins.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex h-11 items-center gap-2 font-medium">
          <input type="checkbox" name="nonlues" value="1" defaultChecked={nonLues} className="size-5 accent-brand" />
          {m.inbox.unreadOnly}
        </label>
        {reservation && <input type="hidden" name="reservation" value={reservation} />}
        <button type="submit" className="h-11 rounded-sm bg-ink px-5 font-semibold text-white hover:bg-black">
          {m.inbox.filter}
        </button>
      </form>

      <p className="mt-4 text-ink-muted" data-testid="conversation-count">
        {plural(m.inbox.count, items.length, locale)}
        {reservation && m.inbox.ofBooking}
        {truncated && m.inbox.truncated}
      </p>
      {items.length === 0 ? (
        <p className="mt-3 rounded-lg border border-line bg-white p-5 text-ink-muted">{m.inbox.none}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
          {items.map((c) => (
            <li key={c.id} className="p-3 md:px-4" data-testid="conversation-row">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <Link href={`/admin/messagerie/${c.id}`} className={`hover:underline ${c.unreadCount ? "font-bold" : "font-semibold"}`}>
                    {c.guestName ?? (c.platformRef ? fill(m.guestRef, { ref: c.platformRef }) : m.unknownSender)}
                  </Link>
                  {c.unreadCount > 0 && <span className="ms-2 rounded-pill bg-brand px-2 py-0.5 text-micro font-semibold text-white">{plural(m.inbox.unreadBadge, c.unreadCount, locale)}</span>}
                  <p className="text-caption text-ink-muted">
                    {c.listing?.title ?? m.noListing}
                    {c.booking && fill(m.stay, { from: day(c.booking.checkIn), to: day(c.booking.checkOut) })}
                    {c.assignee && ` · ${c.assignee.name}`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-caption">
                  {c.booking && <SourceBadge source={c.booking.source} label={t.bookings.source[c.booking.source]} />}
                  {c.channels.map((ch) => (
                    <span key={ch} className="rounded-pill border border-line px-2 py-0.5">
                      {m.channel[ch]}
                    </span>
                  ))}
                  <span className="text-ink-muted">{m.status[c.status]}</span>
                  <time dateTime={c.lastMessageAt} className="text-ink-muted">
                    {staffDateTime(new Date(c.lastMessageAt), locale)}
                  </time>
                </div>
              </div>
              {c.preview && (
                <p className="mt-1 truncate text-caption">
                  <span className="text-ink-muted">{c.preview.channel === "NOTE" ? m.inbox.notePrefix : c.preview.direction === "OUT" ? m.inbox.youPrefix : ""}</span>
                  {c.preview.text}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </AdminPage>
  );
}
