import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { DefaultTemplatesButton, ListingAutoForm } from "@/components/admin/messaging/MessagingPanels";
import { MessagingTabs } from "@/components/admin/messaging/MessagingTabs";
import { fill, staffMessages } from "@/lib/i18n/staff";
import { DEFAULT_SEND_MINUTES } from "@/lib/messaging/schedule";
import { formatTimeOfDay } from "@/lib/operations/schedule";
import { requireAdminPage } from "@/lib/server/authz";
import { toSendCount } from "@/lib/server/messaging/auto";
import { unreadCount } from "@/lib/server/messaging/inbox";
import { listingAutoSettings, listTemplates } from "@/lib/server/messaging/templates";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Modèles de messages");

/**
 * Templates (Lot 8, associés): the automatic messages of a stay — one per moment, in French, Spanish and English (a
 * missing language falls back to French), with its time and channel — and the replies of the composer; then, per
 * home, which automatic messages its guests get.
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
  const [{ auto, replies }, homes, toSend, unread] = await Promise.all([listTemplates(access.organizationId), listingAutoSettings(access.organizationId), toSendCount(access.organizationId), unreadCount(access.organizationId)]);
  const missing = auto.filter((a) => !a.template).length;
  const locale = access.user.locale ?? "fr";
  const st = staffMessages(locale);
  const m = st.messaging;
  const x = m.templates;

  return (
    <AdminPage title={m.tabs.templates} intro={x.intro} locale={locale}>
      <MessagingTabs current="templates" toSend={toSend} unread={unread} t={m.tabs} locale={locale} />
      {(missing > 0 || replies.length === 0) && (
        <div className="mb-6 rounded-lg border border-line bg-white p-4">
          <p className="mb-3">{x.missing}</p>
          <DefaultTemplatesButton label={m.panels.createDefaults} />
        </div>
      )}
      <section aria-labelledby="auto-title">
        <h2 id="auto-title" className="text-title-m font-semibold">
          {x.auto}
        </h2>
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
          {auto.map(({ trigger, template: t }) => (
            <li key={trigger} className="flex flex-col gap-1 p-3 md:flex-row md:items-center md:justify-between md:px-4" data-testid="auto-template" data-trigger={trigger}>
              <div>
                <p className="font-semibold">{st.bookings.autoTrigger[trigger]}</p>
                <p className="text-caption text-ink-muted">
                  {t
                    ? `${t.name} · ${t.enabled ? x.active : x.disabled} · ${trigger === "BOOKING_CONFIRMED" ? x.atBooking : fill(x.at, { time: formatTimeOfDay(t.sendAtMinutes ?? DEFAULT_SEND_MINUTES[trigger] ?? 600) })} · ${m.templateChannel[t.channel]} · ${["fr", "es", "en"].filter((l) => t.bodies[l as "fr"]).join(", ").toUpperCase()}`
                    : x.noTemplate}
                </p>
              </div>
              {t ? (
                <Link href={`/admin/messagerie/modeles/${t.id}`} className="font-semibold underline underline-offset-2">
                  {x.edit}
                </Link>
              ) : (
                <Link href={`/admin/messagerie/modeles/nouveau?moment=${trigger}`} className="font-semibold underline underline-offset-2">
                  {x.create}
                </Link>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="replies-title" className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="replies-title" className="text-title-m font-semibold">
            {x.replies}
          </h2>
          <Link href="/admin/messagerie/modeles/nouveau" className="font-semibold underline underline-offset-2">
            {x.addReply}
          </Link>
        </div>
        {replies.length === 0 ? (
          <p className="mt-3 rounded-lg border border-line bg-white p-5 text-ink-muted">{x.noReply}</p>
        ) : (
          <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
            {replies.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 p-3 md:px-4">
                <span className="font-semibold">{t.name}</span>
                <Link href={`/admin/messagerie/modeles/${t.id}`} className="font-semibold underline underline-offset-2">
                  {x.edit}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="homes-title" className="mt-8">
        <h2 id="homes-title" className="text-title-m font-semibold">
          {x.perHome}
        </h2>
        <p className="mt-1 text-ink-muted">{x.perHomeText}</p>
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
          {homes.map((h) => (
            <li key={h.id}>
              <ListingAutoForm listing={h} t={m.panels.listingAuto} triggers={st.bookings.autoTrigger} />
            </li>
          ))}
        </ul>
      </section>
    </AdminPage>
  );
}
