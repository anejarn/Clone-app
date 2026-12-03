import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { PriceReminderDone } from "@/components/admin/channels/EmailForms";
import { SyncTabs } from "@/components/admin/channels/SyncTabs";
import { fill, staffDateTime, staffMessages } from "@/lib/i18n/staff";
import { staffComputedText } from "@/lib/i18n/staff/computed";
import { isolate } from "@/lib/i18n/staff/text";
import { requireAdminPage } from "@/lib/server/authz";
import { syncAlerts } from "@/lib/server/channels/conflicts";
import { listPriceReminders, type PriceReminderView } from "@/lib/server/channels/price-reminders";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Prix à reporter");

/**
 * Synchronisation → Prix à reporter (ADMIN, Lot 7b): iCal carries no prices, so every price change in Sigma (a season
 * or event, a home's base price, minimum stay or cleaning fee) is listed per connected platform until it is reported.
 */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { organizationId, user } = await requireAdminPage("/admin/synchronisation");
  const locale = user.locale ?? "fr";
  const st = staffMessages(locale);
  const s = st.sync;
  const x = s.prices;
  const src = st.bookings.source;
  const dt = (d: Date) => staffDateTime(d, locale);
  // A rule's name is what the team typed: never translated.
  const value = (label: string, v: string) => (label === "Nom" ? v : staffComputedText(v, locale));
  // The reminders' labels are stored in French (lib/channels/price-reminders.ts): shown in the member's language; values stay as stored.
  const lineLabel = (label: string) => {
    const night = /^Nuit du (\d{2}\/\d{2}\/\d{4})$/.exec(label);
    if (night) return fill(x.night, { date: isolate(night[1], locale) });
    return (x.lines as Record<string, string>)[label] ?? label;
  };
  const subject = (label: string) => {
    const m = /^(Prix du bien|Prix par nuit) · (.*)$/.exec(label);
    return m ? fill(m[1] === "Prix du bien" ? x.listingPrices : x.nightPrices, { title: m[2] }) : label;
  };
  const [alerts, open, done] = await Promise.all([syncAlerts(organizationId), listPriceReminders(organizationId), listPriceReminders(organizationId, { done: true, take: 30 })]);
  const byListing = new Map<string, PriceReminderView[]>();
  for (const r of open) byListing.set(r.listingId, [...(byListing.get(r.listingId) ?? []), r]);
  return (
    <AdminPage title={st.titles["Prix à reporter"]} intro={x.intro} locale={locale}>
      <SyncTabs current="prix" alerts={alerts} t={s.tabs} />
      <div className="space-y-6">
        {open.length === 0 ? (
          <p className="rounded-lg border border-line bg-white p-4 text-ink-muted" data-testid="no-price-reminders">
            {x.none}
          </p>
        ) : (
          [...byListing.entries()].map(([listingId, items]) => (
            <section key={listingId} className="rounded-lg border-2 border-[#8a5a00] bg-white p-4 md:p-5" aria-labelledby={`pr-${listingId}`} data-testid="price-reminders-listing">
              <h2 id={`pr-${listingId}`} className="text-title-s font-semibold">
                <Link href={`/admin/biens/${listingId}/plateformes`} className="hover:underline">
                  {items[0].listingTitle}
                </Link>
              </h2>
              <ul className="mt-3 divide-y divide-line">
                {items.map((r) => (
                  <li key={r.id} className="flex flex-col gap-2 py-3 md:flex-row md:items-start md:justify-between" data-testid="price-reminder" data-source={r.source}>
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {src[r.source]} · {subject(r.subjectLabel)}
                      </p>
                      <ul className="mt-1 space-y-0.5 text-caption">
                        {r.changes.map((c) => (
                          <li key={c.label}>
                            <span className="text-ink-muted">{lineLabel(c.label)} : </span>
                            <span className="line-through decoration-ink-faint">{c.before === null ? "—" : value(c.label, c.before)}</span> → <strong>{c.after === null ? x.deleted : value(c.label, c.after)}</strong>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-1 text-caption text-ink-muted">{fill(x.changedOn, { date: dt(r.updatedAt) })}</p>
                    </div>
                    <PriceReminderDone reminderId={r.id} label={src[r.source]} t={s.emailForms} />
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
        <section aria-labelledby="done-title">
          <h2 id="done-title" className="mb-3 text-title-s font-semibold">
            {x.done}
          </h2>
          {done.length === 0 ? (
            <p className="text-ink-muted">{x.noneDone}</p>
          ) : (
            <ul className="divide-y divide-line rounded-lg border border-line bg-white">
              {done.map((r) => (
                <li key={r.id} className="px-4 py-3">
                  <p className="font-medium">
                    {r.listingTitle} · {src[r.source]} · {subject(r.subjectLabel)}
                  </p>
                  <p className="text-caption text-ink-muted">{fill(x.doneOn, { date: r.doneAt ? dt(r.doneAt) : "" })}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AdminPage>
  );
}
