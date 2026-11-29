import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { SourceBadge } from "@/components/admin/bookings/SourceBadge";
import { ManualSend, UpcomingActions } from "@/components/admin/messaging/MessagingPanels";
import { MessagingTabs } from "@/components/admin/messaging/MessagingTabs";
import { formatDate, formatDateTime, pluralize } from "@/lib/format";
import { CHANNEL_LABEL, DELIVERY_LABEL, TRIGGER_LABEL } from "@/lib/messaging/labels";
import { requireAdminPage } from "@/lib/server/authz";
import { toSendList } from "@/lib/server/messaging/auto";
import { unreadCount } from "@/lib/server/messaging/inbox";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Messages à envoyer");

const day = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`));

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

  return (
    <AdminPage
      title="Messages à envoyer"
      intro="Aucun fournisseur WhatsApp ou e-mail n'est encore choisi : Sigma prépare les messages, vous les envoyez en un clic depuis votre téléphone ou votre messagerie, puis vous les marquez comme envoyés."
    >
      <MessagingTabs current="send" toSend={waiting.length} unread={unread} />
      <section aria-labelledby="waiting-title">
        <h2 id="waiting-title" className="text-title-m font-semibold">
          À envoyer maintenant
        </h2>
        <p className="mt-1 text-ink-muted" data-testid="to-send-count">
          {pluralize(waiting.length, "message", "messages")}
        </p>
        {waiting.length === 0 ? (
          <p className="mt-3 rounded-lg border border-line bg-white p-5 text-ink-muted">Rien à envoyer pour l&apos;instant.</p>
        ) : (
          <ul className="mt-3 space-y-4">
            {waiting.map((m) => (
              <li key={m.id} className="rounded-lg border border-line bg-white p-4" data-testid="to-send" data-trigger={m.auto?.trigger ?? ""} data-booking={m.booking?.id ?? ""}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <Link href={`/admin/messagerie/${m.conversationId}`} className="font-semibold hover:underline">
                      {m.guestName ?? "Voyageur"}
                    </Link>
                    <p className="text-caption text-ink-muted">
                      {m.listingTitle ?? "Sans logement"}
                      {m.booking && ` · du ${day(m.booking.checkIn)} au ${day(m.booking.checkOut)}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-caption">
                    {m.booking && <SourceBadge source={m.booking.source} />}
                    <span className="rounded-pill border border-line px-2 py-0.5">{CHANNEL_LABEL[m.channel]}</span>
                    <span>{m.auto ? `Automatique : ${TRIGGER_LABEL[m.auto.trigger]}` : "Réponse de l'équipe"}</span>
                    {m.deliveryStatus === "FAILED" && <span className="font-semibold text-error">{DELIVERY_LABEL.FAILED}</span>}
                    <time dateTime={m.createdAt} className="text-ink-muted">
                      {formatDateTime(new Date(m.createdAt))}
                    </time>
                  </div>
                </div>
                {m.subject && <p className="mt-2 font-semibold">{m.subject}</p>}
                <p className="mt-2 whitespace-pre-wrap rounded-sm bg-surface-2 p-3 text-caption" data-testid="to-send-text">
                  {m.text}
                </p>
                {m.auto && m.auto.missing.length > 0 && <p className="mt-1 text-caption text-error">Champs sans valeur : {m.auto.missing.join(", ")} — complétez le message avant de l&apos;envoyer.</p>}
                <ManualSend messageId={m.id} channel={m.channel} links={m.links} text={m.text} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="upcoming-title" className="mt-10">
        <h2 id="upcoming-title" className="text-title-m font-semibold">
          Messages automatiques prévus (3 jours)
        </h2>
        <p className="mt-1 text-ink-muted">Préparés par le traitement en arrière-plan à leur heure (heure de Marrakech), dans la langue du voyageur.</p>
        {upcoming.length === 0 ? (
          <p className="mt-3 rounded-lg border border-line bg-white p-5 text-ink-muted">Aucun message automatique prévu.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
            {upcoming.map((a) => (
              <li key={a.id} className="flex flex-col gap-2 p-3 md:flex-row md:items-center md:justify-between md:px-4" data-testid="upcoming" data-trigger={a.trigger} data-booking={a.bookingId}>
                <div>
                  <p className="font-semibold">
                    {TRIGGER_LABEL[a.trigger]} · {a.due ? "dû maintenant" : formatDateTime(new Date(a.scheduledAt))}
                  </p>
                  <p className="text-caption text-ink-muted">
                    <Link href={`/admin/reservations/${a.bookingId}`} className="underline underline-offset-2">
                      {a.guestName ?? "Voyageur"}
                    </Link>{" "}
                    · {a.listingTitle} · du {day(a.checkIn)} au {day(a.checkOut)}
                  </p>
                </div>
                <UpcomingActions autoMessageId={a.id} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </AdminPage>
  );
}
