import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffMad, staffMessages, staffNumber } from "@/lib/i18n/staff";
import { bpsToPercent } from "@/lib/money";
import { NEIGHBOURHOODS } from "@/lib/neighbourhoods";
import { isoNight } from "@/lib/pricing";
import { staffToday } from "@/lib/server/admin/bookings";
import { requireAdminPage } from "@/lib/server/authz";
import { marketOverview } from "@/lib/server/market";
import { staffTitle } from "@/lib/server/staff-metadata";
import { clearMarketAction, fetchMarketAction, importMarketCsvAction, saveMarketSettingsAction } from "../dynamic-actions";

export const generateMetadata = staffTitle("Données de marché");

/** V2-4: market data of comparable homes (CSV import, disabled provider), its weight in the suggestions, statistics. */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { organizationId, user } = await requireAdminPage("/admin/revenus");
  const locale = user.locale ?? "fr";
  const m = staffMessages(locale);
  const t = m.dynamic.market;
  const o = await marketOverview(organizationId, isoNight(staffToday()));
  const nameOf = (slug: string) => NEIGHBOURHOODS.find((n) => n.slug === slug)?.name ?? slug;
  const pct = (bps: number) => staffNumber(`${bpsToPercent(bps)} %`, locale);
  return (
    <AdminPage title={t.title} intro={t.intro} locale={locale}>
      <Link href="/admin/revenus" className="mb-4 inline-block font-medium underline underline-offset-2">
        {m.revenue.back}
      </Link>
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="weight" className="rounded-lg border border-line bg-white p-4 md:p-6">
          <h2 id="weight" className="text-title-s font-semibold">
            {t.settings}
          </h2>
          <ActionForm action={saveMarketSettingsAction} submit={t.save} className="mt-3 space-y-3" testId="market-settings">
            <label className="block">
              <span className={labelClass}>{t.weight}</span>
              <input name="weight" required inputMode="decimal" defaultValue={bpsToPercent(o.params.weightBps)} className={fieldClass} />
            </label>
            <label className="block">
              <span className={labelClass}>{t.minSamples}</span>
              <input name="minSamples" required inputMode="numeric" defaultValue={o.params.minSamples} className={fieldClass} />
            </label>
            <label className="block">
              <span className={labelClass}>{t.window}</span>
              <input name="windowDays" required inputMode="numeric" defaultValue={o.params.windowDays} className={fieldClass} />
            </label>
          </ActionForm>
        </section>
        <section aria-labelledby="import" className="rounded-lg border border-line bg-white p-4 md:p-6">
          <h2 id="import" className="text-title-s font-semibold">
            {t.import}
          </h2>
          <p className="mt-1 text-caption text-ink-muted">{t.importHelp}</p>
          <ActionForm action={importMarketCsvAction} submit={t.importSubmit} className="mt-3 space-y-3" testId="market-import">
            <label className="block">
              <span className={labelClass}>{t.file}</span>
              <input type="file" name="file" required accept=".csv,text/csv,text/plain" className="block w-full text-body" />
            </label>
          </ActionForm>
          <h3 className="mt-6 font-semibold">{t.provider}</h3>
          <p className="mt-1 text-caption text-ink-muted" data-testid="market-provider">
            {o.provider.enabled ? fill(t.providerOn, { name: o.provider.name }) : t.providerOff}
          </p>
          {o.provider.enabled && <ActionForm action={fetchMarketAction} submit={t.fetch} variant="outline" className="mt-2 space-y-2" />}
        </section>
      </div>
      <section aria-labelledby="stats" className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="stats" className="text-title-s font-semibold">
          {fill(t.stats, { n: o.total })}
        </h2>
        <p className="mt-1 text-caption text-ink-muted">{t.statsHelp}</p>
        {o.rows.length === 0 ? (
          <p className="mt-3 text-ink-muted">{t.none}</p>
        ) : (
          <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label={t.stats.replace("{n}", String(o.total))}>
            <table className="w-full min-w-[640px] text-body" data-testid="market-stats">
              <thead>
                <tr className="border-b border-line text-caption text-ink-muted">
                  <th className="py-2 pe-3 text-start font-medium">{t.neighbourhood}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t.bedrooms}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t.month}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t.samples}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t.median}</th>
                  <th className="py-2 text-start font-medium">{t.occupancy}</th>
                </tr>
              </thead>
              <tbody>
                {o.rows.map((r) => (
                  <tr key={`${r.neighbourhood}|${r.bedrooms}|${r.month}`} className="border-b border-line last:border-0">
                    <td className="py-2 pe-3">{nameOf(r.neighbourhood)}</td>
                    <td className="py-2 pe-3">{r.bedrooms}</td>
                    <td className="py-2 pe-3">{`${r.month.slice(5, 7)}/${r.month.slice(0, 4)}`}</td>
                    <td className="py-2 pe-3">{r.stats.samples}</td>
                    <td className="py-2 pe-3">{r.stats.medianCents === null ? "—" : staffMad(r.stats.medianCents, locale)}</td>
                    <td className="py-2">{r.stats.occupancyBps === null ? "—" : pct(r.stats.occupancyBps)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {o.truncated && <p className="mt-2 text-caption text-ink-muted">{fill(t.truncated, { n: o.rows.length })}</p>}
          </div>
        )}
        {o.total > 0 && <ActionForm action={clearMarketAction} submit={t.clear} variant="link" className="mt-4 space-y-2" confirmText={t.confirmClear} />}
      </section>
    </AdminPage>
  );
}
