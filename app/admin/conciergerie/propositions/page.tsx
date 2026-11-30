import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { UpsellHomesForm, UpsellSettingsForm } from "@/components/admin/upsell/UpsellForms";
import { formatBps } from "@/lib/dashboard/metrics";
import { fill, staffMad, staffMessages, staffNumber, type StaffLocale, type StaffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { upsellConversion, upsellSettingsView } from "@/lib/server/upsell/admin";
import type { UpsellStats } from "@/lib/upsell/stats";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Ventes au bon moment");

const num = "px-3 py-2 text-end tabular-nums";

/**
 * « Ventes au bon moment » (Lot 9b, associés): the conversion of the proposals (sent with an automatic message → a
 * request made from it), the moments and their services, the preparation time and the homes opted out.
 */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

function StatsTable({ title, stats, testId, t, locale }: { title: string; stats: UpsellStats; testId: string; t: StaffMessages["concierge"]; locale: StaffLocale }) {
  const x = t.upsell;
  const formatMad = (c: number) => staffMad(c, locale);
  const rate = (bps: number | null) => staffNumber(formatBps(bps), locale);
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-white" data-testid={testId}>
      <table className="w-full min-w-[640px] text-body">
        <caption className="px-3 py-3 text-start font-semibold">{title}</caption>
        <thead className="bg-surface-2 text-caption text-ink-muted">
          <tr>
            <th scope="col" className="px-3 py-2 text-start font-medium">
              {x.moment}
            </th>
            <th scope="col" className={num}>
              {x.sent}
            </th>
            <th scope="col" className={num}>
              {x.followed}
            </th>
            <th scope="col" className={num}>
              {x.rate}
            </th>
            <th scope="col" className={num}>
              {x.confirmed}
            </th>
            <th scope="col" className={num}>
              {x.revenue}
            </th>
            <th scope="col" className={num}>
              {x.margin}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {stats.byMoment.map((m) => (
            <tr key={m.trigger}>
              <th scope="row" className="px-3 py-2 text-start font-normal">
                {t.moment[m.trigger]}
              </th>
              <td className={num}>{m.sent}</td>
              <td className={num}>{m.converted}</td>
              <td className={num}>{rate(m.conversionBps)}</td>
              <td className={num}>{m.confirmed}</td>
              <td className={num}>{formatMad(m.saleCents)}</td>
              <td className={num}>{formatMad(m.marginCents)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t-2 border-line font-semibold">
          <tr>
            <th scope="row" className="px-3 py-2 text-start">
              {x.total}
            </th>
            <td className={num} data-testid={`${testId}-sent`}>
              {stats.total.sent}
            </td>
            <td className={num}>{stats.total.converted}</td>
            <td className={num} data-testid={`${testId}-rate`}>
              {rate(stats.total.conversionBps)}
            </td>
            <td className={num}>{stats.total.confirmed}</td>
            <td className={num}>{formatMad(stats.total.saleCents)}</td>
            <td className={num}>{formatMad(stats.total.marginCents)}</td>
          </tr>
        </tfoot>
      </table>
      <p className="border-t border-line px-3 py-2 text-caption text-ink-muted">
        {fill(x.guideOnly, { requests: stats.guideOnly.requests, confirmed: stats.guideOnly.confirmed, margin: formatMad(stats.guideOnly.marginCents) })}
      </p>
    </div>
  );
}

async function Content() {
  const access = await requireAdminPage("/admin/conciergerie/propositions");
  const [view, last30, all] = await Promise.all([upsellSettingsView(access), upsellConversion(access.organizationId, 30), upsellConversion(access.organizationId, null)]);
  const locale = access.user.locale ?? "fr";
  const st = staffMessages(locale);
  const c = st.concierge;
  const x = c.upsell;
  return (
    <AdminPage title={st.titles["Ventes au bon moment"]} intro={x.intro} locale={locale}>
      <p className="mb-6">
        <Link href="/admin/conciergerie" className="font-semibold underline underline-offset-2">
          {c.back}
        </Link>
      </p>
      <div className="space-y-8">
        <section aria-labelledby="conv-title" className="space-y-4">
          <h2 id="conv-title" className="text-title-m font-semibold">
            {x.conversion}
          </h2>
          <p className="text-ink-muted">{x.conversionHelp}</p>
          <StatsTable title={x.last30} stats={last30} testId="upsell-stats-30" t={c} locale={locale} />
          <StatsTable title={x.sinceStart} stats={all} testId="upsell-stats-all" t={c} locale={locale} />
        </section>
        <section aria-labelledby="settings-title" className="space-y-4">
          <h2 id="settings-title" className="text-title-m font-semibold">
            {x.settings}
          </h2>
          <p className="text-ink-muted">{x.settingsHelp}</p>
          {view.services.length === 0 ? (
            <p className="text-ink-muted">{x.noService}</p>
          ) : (
            <UpsellSettingsForm moments={view.moments} services={view.services} prepMinutes={view.prepMinutes} t={c} />
          )}
        </section>
        <section aria-labelledby="homes-title" className="space-y-4">
          <h2 id="homes-title" className="text-title-m font-semibold">
            {x.homes}
          </h2>
          <UpsellHomesForm homes={view.homes} t={x} />
        </section>
      </div>
    </AdminPage>
  );
}
