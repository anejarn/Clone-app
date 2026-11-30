import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { SourceBadge } from "@/components/admin/bookings/SourceBadge";
import { AssignForm, Composer, ConversationStatusButtons, ManualSend, MarkRead, NoteForm, TicketFromMessage, TranslationForm } from "@/components/admin/messaging/MessagingPanels";
import { MessagingTabs } from "@/components/admin/messaging/MessagingTabs";
import type { ChannelCapabilities } from "@/lib/channels/messaging/types";
import { matchLocale } from "@/lib/i18n/locales";
import { fill, staffDate, staffDateTime, staffMessages, type StaffMessages } from "@/lib/i18n/staff";
import { REPLY_CHANNELS } from "@/lib/messaging/form";
import { aiAvailability } from "@/lib/server/ai/settings";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { toSendCount } from "@/lib/server/messaging/auto";
import { composerTemplates, getConversation, unreadCount } from "@/lib/server/messaging/inbox";
import { ID_RE } from "@/lib/server/schemas";
import { isTranslationLanguage } from "@/lib/translation";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Conversation");

/** Who delivers a channel's messages, in the member's language (lib/channels/messaging writes it in French). */
function capabilityText(cap: ChannelCapabilities, m: StaffMessages["messaging"]): string {
  const c = m.capability;
  if (cap.canSend && cap.provider) return fill(c.sentBy, { provider: cap.provider });
  if (cap.channel === "EMAIL") return c.manualEmail;
  if (cap.channel === "WHATSAPP") return c.manualWhatsapp;
  if (cap.channel === "NOTE") return c.note;
  if (cap.channel === "SMS") return c.sms;
  return fill(c.platform, { name: m.channel[cap.channel] });
}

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
  const staffLocale = access.user.locale ?? "fr";
  const t = staffMessages(staffLocale);
  const m = t.messaging;
  const p = m.panels;
  const day = (iso: string) => staffDate(new Date(`${iso}T00:00:00Z`), staffLocale);
  const langName = (l: string | null) => (l && isTranslationLanguage(l) ? m.languages[l] : l);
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
  const title = c.guest.name ?? (c.platformRef ? fill(m.guestRef, { ref: c.platformRef }) : m.unknownSender);
  const capabilities = c.capabilities.map((cap) => ({ ...cap, status: capabilityText(cap, m) }));
  const categories = t.tickets.category;
  const priorities = t.tickets.priority;

  return (
    <AdminPage title={title} locale={staffLocale}>
      <MessagingTabs current="inbox" toSend={toSend} unread={unread} t={m.tabs} locale={staffLocale} />
      <MarkRead conversationId={c.id} unread={c.unreadCount} />
      <p className="mb-4">
        <Link href="/admin/messagerie" className="font-semibold underline underline-offset-2">
          {m.conversation.back}
        </Link>
      </p>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-6">
          <section aria-labelledby="thread-title" className="rounded-lg border border-line bg-white p-4 md:p-6">
            <h2 id="thread-title" className="mb-3 text-title-s font-semibold">
              {m.conversation.messages}
            </h2>
            {c.messages.length === 0 ? (
              <p className="text-ink-muted">{m.conversation.noMessage}</p>
            ) : (
              <ol className="space-y-4" data-testid="thread">
                {c.messages.map((msg) => {
                  const note = msg.channel === "NOTE";
                  const out = msg.direction === "OUT";
                  return (
                    <li
                      key={msg.id}
                      data-testid="message"
                      data-direction={msg.direction}
                      data-channel={msg.channel}
                      data-delivery={msg.deliveryStatus ?? ""}
                      className={`rounded-lg border p-3 ${note ? "border-dashed border-sep bg-surface-2" : out ? "ms-4 border-brand-tint bg-brand-tint md:ms-10" : "me-4 border-line bg-white md:me-10"}`}
                    >
                      <p className="flex flex-wrap items-center gap-x-2 text-caption text-ink-muted">
                        <span className="font-semibold text-ink">{note ? fill(m.conversation.internalNote, { author: msg.author ?? m.conversation.team }) : out ? (msg.author ?? m.conversation.team) : (c.guest.name ?? m.conversation.guest)}</span>
                        <span>· {m.channel[msg.channel]}</span>
                        {msg.auto && <span>{fill(m.conversation.auto, { trigger: m.triggerShort[msg.auto.trigger] })}</span>}
                        <time dateTime={msg.createdAt}>· {staffDateTime(new Date(msg.createdAt), staffLocale)}</time>
                        {msg.language && <span>· {langName(msg.language)}</span>}
                        {msg.deliveryStatus && (
                          <span className={msg.deliveryStatus === "MANUAL" || msg.deliveryStatus === "FAILED" ? "font-semibold text-error" : ""} data-testid="delivery">
                            · {m.delivery[msg.deliveryStatus]}
                            {msg.sentVia?.startsWith("manual:") && (msg.sentBy ? fill(m.conversation.byHandBy, { name: msg.sentBy }) : m.conversation.byHand)}
                          </span>
                        )}
                      </p>
                      {msg.subject && <p className="mt-1 font-semibold">{msg.subject}</p>}
                      <p className="mt-1 whitespace-pre-wrap break-words" data-testid="message-text">
                        {msg.text}
                      </p>
                      {msg.auto && msg.auto.missing.length > 0 && <p className="mt-1 text-caption text-error">{fill(m.conversation.missing, { fields: msg.auto.missing.join(", ") })}</p>}
                      {msg.attachments.length > 0 && (
                        <ul className="mt-2 flex flex-wrap gap-2 text-caption">
                          {msg.attachments.map((a) => (
                            <li key={a.index}>
                              <a href={`/api/admin/messagerie/pieces/${msg.id}/${a.index}`} className="underline underline-offset-2" target="_blank" rel="noreferrer">
                                {fill(m.conversation.kb, { name: a.name, size: Math.max(1, Math.round(a.size / 1024)) })}
                              </a>
                            </li>
                          ))}
                        </ul>
                      )}
                      {msg.translation && (
                        <p className="mt-2 border-s-2 border-brand ps-2 text-caption" data-testid="translation">
                          <span className="font-semibold">{fill(m.conversation.translation, { language: langName(msg.translationLanguage) ?? "" })}</span>
                          <span className="whitespace-pre-wrap">{msg.translation}</span>
                        </p>
                      )}
                      {msg.links && <ManualSend messageId={msg.id} channel={msg.channel} links={msg.links} text={msg.text} t={p.manual} channelLabel={m.channel[msg.channel]} />}
                      {!note && <TranslationForm messageId={msg.id} translation={msg.translation} translationLanguage={msg.translationLanguage} ai={aiTranslate.ok} t={p.translation} languages={m.languages} />}
                      {!note && !out && aiTask.ok && <TicketFromMessage messageId={msg.id} listings={homes} t={p.ticket} labels={{ category: t.tickets.categoryLabel, priority: t.tickets.priorityLabel }} categories={categories} priorities={priorities} />}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
          <Composer
            conversationId={c.id}
            capabilities={capabilities}
            channels={REPLY_CHANNELS.filter((ch) => ch === c.replyChannel || ch === "WHATSAPP" || ch === "EMAIL" || c.channels.includes(ch) || (c.booking && ch === c.booking.source))}
            defaultChannel={c.replyChannel}
            templates={templates}
            t={p.composer}
            channelLabels={m.channel}
          />
          <NoteForm conversationId={c.id} t={p.note} />
        </div>
        <div className="space-y-6">
          <section className="space-y-3 rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="guest-title">
            <h2 id="guest-title" className="text-title-s font-semibold">
              {m.conversation.guest}
            </h2>
            <dl className="space-y-1 text-caption">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">{m.conversation.name}</dt>
                <dd className="text-end font-medium">{c.guest.name ?? "—"}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">{m.conversation.phone}</dt>
                <dd className="text-end font-medium" dir="ltr">
                  {c.guest.phone ?? "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">{m.conversation.email}</dt>
                <dd className="break-all text-end font-medium">{c.guest.email ?? "—"}</dd>
              </div>
              {locale && (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">{m.conversation.language}</dt>
                  <dd className="text-end font-medium">{m.languages[locale]}</dd>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">{m.conversation.status}</dt>
                <dd className="text-end font-medium" data-testid="conversation-status">
                  {m.status[c.status]}
                </dd>
              </div>
            </dl>
            {c.booking ? (
              <div className="rounded-sm bg-surface-2 p-3 text-caption" data-testid="conversation-booking">
                <p className="flex flex-wrap items-center gap-2">
                  <SourceBadge source={c.booking.source} label={t.bookings.source[c.booking.source]} />
                  {c.booking.externalRef && <span>{fill(m.conversation.ref, { ref: c.booking.externalRef })}</span>}
                </p>
                <p className="mt-1">
                  {c.listing?.title}
                  {fill(m.stay, { from: day(c.booking.checkIn), to: day(c.booking.checkOut) })}
                  {c.booking.status === "CANCELLED" && m.conversation.cancelled}
                </p>
                <Link href={`/admin/reservations/${c.booking.id}`} className="mt-1 inline-block font-semibold underline underline-offset-2">
                  {m.conversation.seeBooking}
                </Link>
              </div>
            ) : (
              <p className="text-caption text-ink-muted">{c.platformRef ? fill(m.conversation.waitingBooking, { ref: c.platformRef }) : m.conversation.noBooking}</p>
            )}
            <ConversationStatusButtons conversationId={c.id} status={c.status} t={p.statusActions} />
            <AssignForm conversationId={c.id} assigneeId={c.assignee?.id ?? null} admins={admins} t={p.assign} />
          </section>
          <section className="rounded-lg border border-line bg-white p-4 text-caption md:p-6" aria-labelledby="channels-title">
            <h2 id="channels-title" className="mb-2 text-title-s font-semibold">
              {m.conversation.whoDelivers}
            </h2>
            <ul className="space-y-1">
              {capabilities
                .filter((cap) => cap.channel !== "NOTE" && cap.channel !== "SMS")
                .map((cap) => (
                  <li key={cap.channel}>
                    <strong>{fill(m.conversation.capabilityOf, { channel: m.channel[cap.channel] })}</strong>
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
