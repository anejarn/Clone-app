import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { SourceBadge } from "@/components/admin/bookings/SourceBadge";
import { AssignForm, Composer, ConversationStatusButtons, ManualSend, MarkRead, NoteForm, TicketFromMessage, TranslationForm } from "@/components/admin/messaging/MessagingPanels";
import { MessagingTabs } from "@/components/admin/messaging/MessagingTabs";
import { formatDate, formatDateTime } from "@/lib/format";
import { LOCALE_INFO, matchLocale } from "@/lib/i18n/locales";
import { REPLY_CHANNELS } from "@/lib/messaging/form";
import { CHANNEL_LABEL, CONVERSATION_STATUS_LABEL, DELIVERY_LABEL, TRIGGER_SHORT } from "@/lib/messaging/labels";
import { aiAvailability } from "@/lib/server/ai/settings";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { toSendCount } from "@/lib/server/messaging/auto";
import { composerTemplates, getConversation, unreadCount } from "@/lib/server/messaging/inbox";
import { ID_RE } from "@/lib/server/schemas";
import { LANGUAGE_LABEL, isTranslationLanguage } from "@/lib/translation";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Conversation");

const day = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`));
const langName = (l: string | null) => (l && isTranslationLanguage(l) ? LANGUAGE_LABEL[l] : l);

/** One conversation (associés): the thread, the stay, the reply with its delivery route, notes, status, assignment. */
export default function Page({ params }: PageProps<"/admin/messagerie/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAdminPage("/admin/messagerie");
  const { id } = await params;
  // Another organization's conversation: not found, like an unknown one.
  const c = ID_RE.test(id) ? await getConversation(access, id) : null;
  if (!c) notFound();
  const [templates, admins, toSend, unread, aiTranslate, aiTask, homes] = await Promise.all([
    composerTemplates(access, c.id),
    db.user.findMany({ where: { organizationId: access.organizationId, role: "ADMIN", deactivatedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    toSendCount(access.organizationId),
    unreadCount(access.organizationId),
    // Lot 13: the AI's translation and « message → panne », when the organization turned them on.
    aiAvailability(access.organizationId, "messageTranslation"),
    aiAvailability(access.organizationId, "messageToTask"),
    db.listing.findMany({ where: { organizationId: access.organizationId, category: "HOME" }, orderBy: [{ title: "asc" }, { id: "asc" }], select: { id: true, title: true } }),
  ]);
  const locale = matchLocale(c.booking?.guestLocale);
  const title = c.guest.name ?? (c.platformRef ? `Voyageur (réf. ${c.platformRef})` : "Expéditeur inconnu");

  return (
    <AdminPage title={title}>
      <MessagingTabs current="inbox" toSend={toSend} unread={unread} />
      <MarkRead conversationId={c.id} unread={c.unreadCount} />
      <p className="mb-4">
        <Link href="/admin/messagerie" className="font-semibold underline underline-offset-2">
          ← Conversations
        </Link>
      </p>
      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-6">
          <section aria-labelledby="thread-title" className="rounded-lg border border-line bg-white p-4 md:p-6">
            <h2 id="thread-title" className="mb-3 text-title-s font-semibold">
              Messages
            </h2>
            {c.messages.length === 0 ? (
              <p className="text-ink-muted">Pas encore de message.</p>
            ) : (
              <ol className="space-y-4" data-testid="thread">
                {c.messages.map((m) => {
                  const note = m.channel === "NOTE";
                  const out = m.direction === "OUT";
                  return (
                    <li
                      key={m.id}
                      data-testid="message"
                      data-direction={m.direction}
                      data-channel={m.channel}
                      data-delivery={m.deliveryStatus ?? ""}
                      className={`rounded-lg border p-3 ${note ? "border-dashed border-sep bg-surface-2" : out ? "ml-4 border-brand-tint bg-brand-tint md:ml-10" : "mr-4 border-line bg-white md:mr-10"}`}
                    >
                      <p className="flex flex-wrap items-center gap-x-2 text-caption text-ink-muted">
                        <span className="font-semibold text-ink">{note ? `Note interne · ${m.author ?? "Équipe"}` : out ? (m.author ?? "Équipe") : (c.guest.name ?? "Voyageur")}</span>
                        <span>· {CHANNEL_LABEL[m.channel]}</span>
                        {m.auto && <span>· automatique ({TRIGGER_SHORT[m.auto.trigger]})</span>}
                        <time dateTime={m.createdAt}>· {formatDateTime(new Date(m.createdAt))}</time>
                        {m.language && <span>· {langName(m.language)}</span>}
                        {m.deliveryStatus && (
                          <span className={m.deliveryStatus === "MANUAL" || m.deliveryStatus === "FAILED" ? "font-semibold text-error" : ""} data-testid="delivery">
                            · {DELIVERY_LABEL[m.deliveryStatus]}
                            {m.sentVia?.startsWith("manual:") && ` (à la main${m.sentBy ? `, ${m.sentBy}` : ""})`}
                          </span>
                        )}
                      </p>
                      {m.subject && <p className="mt-1 font-semibold">{m.subject}</p>}
                      <p className="mt-1 whitespace-pre-wrap break-words" data-testid="message-text">
                        {m.text}
                      </p>
                      {m.auto && m.auto.missing.length > 0 && <p className="mt-1 text-caption text-error">Sans valeur au moment de l&apos;envoi : {m.auto.missing.join(", ")}.</p>}
                      {m.attachments.length > 0 && (
                        <ul className="mt-2 flex flex-wrap gap-2 text-caption">
                          {m.attachments.map((a) => (
                            <li key={a.index}>
                              <a href={`/api/admin/messagerie/pieces/${m.id}/${a.index}`} className="underline underline-offset-2" target="_blank" rel="noreferrer">
                                {a.name} ({Math.max(1, Math.round(a.size / 1024))} Ko)
                              </a>
                            </li>
                          ))}
                        </ul>
                      )}
                      {m.translation && (
                        <p className="mt-2 border-l-2 border-brand pl-2 text-caption" data-testid="translation">
                          <span className="font-semibold">Traduction ({langName(m.translationLanguage)}) : </span>
                          <span className="whitespace-pre-wrap">{m.translation}</span>
                        </p>
                      )}
                      {m.links && <ManualSend messageId={m.id} channel={m.channel} links={m.links} text={m.text} />}
                      {!note && <TranslationForm messageId={m.id} translation={m.translation} translationLanguage={m.translationLanguage} ai={aiTranslate.ok} />}
                      {!note && !out && aiTask.ok && <TicketFromMessage messageId={m.id} listings={homes} />}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
          <Composer
            conversationId={c.id}
            capabilities={c.capabilities}
            channels={REPLY_CHANNELS.filter((ch) => ch === c.replyChannel || ch === "WHATSAPP" || ch === "EMAIL" || c.channels.includes(ch) || (c.booking && ch === c.booking.source))}
            defaultChannel={c.replyChannel}
            templates={templates}
          />
          <NoteForm conversationId={c.id} />
        </div>
        <div className="space-y-6">
          <section className="space-y-3 rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="guest-title">
            <h2 id="guest-title" className="text-title-s font-semibold">
              Voyageur
            </h2>
            <dl className="space-y-1 text-caption">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Nom</dt>
                <dd className="text-right font-medium">{c.guest.name ?? "—"}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Téléphone</dt>
                <dd className="text-right font-medium" dir="ltr">
                  {c.guest.phone ?? "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">E-mail</dt>
                <dd className="break-all text-right font-medium">{c.guest.email ?? "—"}</dd>
              </div>
              {locale && (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">Langue</dt>
                  <dd className="text-right font-medium">{LOCALE_INFO[locale].frenchName}</dd>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Statut</dt>
                <dd className="text-right font-medium" data-testid="conversation-status">
                  {CONVERSATION_STATUS_LABEL[c.status]}
                </dd>
              </div>
            </dl>
            {c.booking ? (
              <div className="rounded-sm bg-surface-2 p-3 text-caption" data-testid="conversation-booking">
                <p className="flex flex-wrap items-center gap-2">
                  <SourceBadge source={c.booking.source} />
                  {c.booking.externalRef && <span>Réf. {c.booking.externalRef}</span>}
                </p>
                <p className="mt-1">
                  {c.listing?.title} · du {day(c.booking.checkIn)} au {day(c.booking.checkOut)}
                  {c.booking.status === "CANCELLED" && " · annulée"}
                </p>
                <Link href={`/admin/reservations/${c.booking.id}`} className="mt-1 inline-block font-semibold underline underline-offset-2">
                  Voir la réservation
                </Link>
              </div>
            ) : (
              <p className="text-caption text-ink-muted">{c.platformRef ? `Aucune réservation ${c.platformRef} dans Sigma pour l'instant : la conversation y sera rattachée dès qu'elle arrive.` : "Aucune réservation rattachée."}</p>
            )}
            <ConversationStatusButtons conversationId={c.id} status={c.status} />
            <AssignForm conversationId={c.id} assigneeId={c.assignee?.id ?? null} admins={admins} />
          </section>
          <section className="rounded-lg border border-line bg-white p-4 text-caption md:p-6" aria-labelledby="channels-title">
            <h2 id="channels-title" className="mb-2 text-title-s font-semibold">
              Qui livre les messages ?
            </h2>
            <ul className="space-y-1">
              {c.capabilities
                .filter((cap) => cap.channel !== "NOTE" && cap.channel !== "SMS")
                .map((cap) => (
                  <li key={cap.channel}>
                    <strong>{CHANNEL_LABEL[cap.channel]} : </strong>
                    {cap.status}
                  </li>
                ))}
            </ul>
          </section>
        </div>
      </div>
    </AdminPage>
  );
}
