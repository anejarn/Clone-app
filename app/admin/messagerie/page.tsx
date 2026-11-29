import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { MessagingTabs } from "@/components/admin/messaging/MessagingTabs";
import { SourceBadge } from "@/components/admin/bookings/SourceBadge";
import { formatDate, formatDateTime, pluralize } from "@/lib/format";
import { CHANNEL_LABEL, CHANNEL_PARAM, CONVERSATION_STATUS_LABEL, CONVERSATION_STATUS_PARAM } from "@/lib/messaging/labels";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { toSendCount } from "@/lib/server/messaging/auto";
import { listConversations, unreadCount } from "@/lib/server/messaging/inbox";
import { ID_RE } from "@/lib/server/schemas";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Messagerie");

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const day = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`));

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
    <AdminPage title="Messagerie" intro="Tous les messages des voyageurs au même endroit : WhatsApp, e-mail et les messages des plateformes reçus par e-mail de notification.">
      <MessagingTabs current="inbox" toSend={toSend} unread={unread} />
      <form method="get" role="search" aria-label="Filtrer les conversations" className="grid gap-3 rounded-lg border border-line bg-white p-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.4fr_1fr_auto_auto] lg:items-end">
        <label className="block">
          <span className="mb-1 block text-micro font-medium">Statut</span>
          <select name="statut" defaultValue={statut} className={field}>
            <option value="">À traiter et en attente</option>
            {Object.entries(CONVERSATION_STATUS_PARAM).map(([k, s]) => (
              <option key={k} value={k}>
                {CONVERSATION_STATUS_LABEL[s]}
              </option>
            ))}
            <option value="toutes">Toutes</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">Canal</span>
          <select name="canal" defaultValue={canal} className={field}>
            <option value="">Tous</option>
            {Object.entries(CHANNEL_PARAM).map(([k, c]) => (
              <option key={k} value={k}>
                {CHANNEL_LABEL[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">Bien</span>
          <select name="bien" defaultValue={bien} className={field}>
            <option value="">Tous</option>
            {homes.map((h) => (
              <option key={h.id} value={h.id}>
                {h.title}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">Chargé</span>
          <select name="charge" defaultValue={charge} className={field}>
            <option value="">Tous</option>
            <option value="personne">Personne</option>
            {admins.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex h-11 items-center gap-2 font-medium">
          <input type="checkbox" name="nonlues" value="1" defaultChecked={nonLues} className="size-5 accent-brand" />
          Non lues
        </label>
        {reservation && <input type="hidden" name="reservation" value={reservation} />}
        <button type="submit" className="h-11 rounded-sm bg-ink px-5 font-semibold text-white hover:bg-black">
          Filtrer
        </button>
      </form>

      <p className="mt-4 text-ink-muted" data-testid="conversation-count">
        {pluralize(items.length, "conversation", "conversations")}
        {reservation && " de cette réservation"}
        {truncated && " (liste limitée : affinez les filtres)"}
      </p>
      {items.length === 0 ? (
        <p className="mt-3 rounded-lg border border-line bg-white p-5 text-ink-muted">Aucune conversation ne correspond à ces critères.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
          {items.map((c) => (
            <li key={c.id} className="p-3 md:px-4" data-testid="conversation-row">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <Link href={`/admin/messagerie/${c.id}`} className={`hover:underline ${c.unreadCount ? "font-bold" : "font-semibold"}`}>
                    {c.guestName ?? (c.platformRef ? `Voyageur (réf. ${c.platformRef})` : "Expéditeur inconnu")}
                  </Link>
                  {c.unreadCount > 0 && <span className="ml-2 rounded-pill bg-brand px-2 py-0.5 text-micro font-semibold text-white">{c.unreadCount} non lu{c.unreadCount > 1 ? "s" : ""}</span>}
                  <p className="text-caption text-ink-muted">
                    {c.listing?.title ?? "Sans logement"}
                    {c.booking && ` · du ${day(c.booking.checkIn)} au ${day(c.booking.checkOut)}`}
                    {c.assignee && ` · ${c.assignee.name}`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-caption">
                  {c.booking && <SourceBadge source={c.booking.source} />}
                  {c.channels.map((ch) => (
                    <span key={ch} className="rounded-pill border border-line px-2 py-0.5">
                      {CHANNEL_LABEL[ch]}
                    </span>
                  ))}
                  <span className="text-ink-muted">{CONVERSATION_STATUS_LABEL[c.status]}</span>
                  <time dateTime={c.lastMessageAt} className="text-ink-muted">
                    {formatDateTime(new Date(c.lastMessageAt))}
                  </time>
                </div>
              </div>
              {c.preview && (
                <p className="mt-1 truncate text-caption">
                  <span className="text-ink-muted">{c.preview.channel === "NOTE" ? "Note : " : c.preview.direction === "OUT" ? "Vous : " : ""}</span>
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
