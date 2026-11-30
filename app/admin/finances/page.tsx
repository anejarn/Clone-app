import { Download } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { MonthClosing } from "@/components/admin/finances/FinanceForms";
import { FinanceTabs, mad as madOf } from "@/components/admin/finances/FinanceViews";
import type { MonthTotals } from "@/lib/finance/ledger";
import { addMonths, isMonth, localMonth } from "@/lib/finance/months";
import { fill, staffDate, staffMessages, staffMonth, type StaffLocale } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { incompleteSplits } from "@/lib/server/finance/bookings";
import { monthOverview } from "@/lib/server/finance/ledger";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Finances");

/** The month's figures by home and by owner, from the journal (ADMIN), with the closing of the month. */
export default function Page({ searchParams }: PageProps<"/admin/finances">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

function Totals({ t, projectedRent, locale, projected }: { t: MonthTotals; projectedRent: number; locale: StaffLocale; projected: string }) {
  const mad = (c: number) => madOf(c, locale);
  return (
    <>
      <td className="px-3 py-2 text-end">{mad(t.grossCents)}</td>
      <td className="px-3 py-2 text-end">{mad(t.platformFeeCents)}</td>
      <td className="px-3 py-2 text-end">{mad(t.commissionCents)}</td>
      <td className="px-3 py-2 text-end">{mad(t.ownerShareCents + t.cleaningOwnerCents)}</td>
      <td className="px-3 py-2 text-end">{mad(t.expensesRebilledCents - t.ownerAdvancesCents)}</td>
      <td className="px-3 py-2 text-end">
        {mad(t.subleaseRentCents + projectedRent)}
        {projectedRent > 0 && <span className="block text-caption text-ink-muted">{projected}</span>}
      </td>
      <td className="px-3 py-2 text-end font-semibold" data-testid="net-due">
        {mad(t.netDueOwnerCents + projectedRent)}
      </td>
    </>
  );
}

const HEAD = ["gross", "fees", "commission", "ownerShare", "rebilled", "rent", "net"] as const;

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requireAdminPage("/admin/finances");
  const locale = access.user.locale ?? "fr";
  const st = staffMessages(locale);
  const fin = st.finances;
  const x = fin.overview;
  const mad = (c: number) => madOf(c, locale);
  const day = (iso: string) => staffDate(new Date(`${iso}T00:00:00Z`), locale);
  const monthLabel = (m: string) => staffMonth(new Date(`${m}-01T00:00:00Z`), locale);
  const sp = await searchParams;
  const current = localMonth(new Date());
  const month = isMonth(sp.mois) ? sp.mois : addMonths(current, -1);
  const [o, incomplete] = await Promise.all([monthOverview(access.organizationId, month), incompleteSplits(access.organizationId)]);
  const label = monthLabel(month);
  const warnings = [
    ...(o.incomplete ? [fill(x.incomplete, { n: o.incomplete })] : []),
    ...(o.draftExpenses ? [fill(x.drafts, { n: o.draftExpenses })] : []),
  ];
  const nav = "inline-flex h-11 items-center rounded-sm border border-line bg-white px-4 font-medium hover:bg-surface-2";
  return (
    <AdminPage title={fill(x.title, { month: label })} intro={x.intro} locale={locale}>
      <FinanceTabs current="/admin/finances" locale={locale} />
      <div className="space-y-6">
        <nav aria-label={fin.monthNav} className="flex flex-wrap items-center gap-3">
          <Link href={`/admin/finances?mois=${addMonths(month, -1)}`} className={nav}>
            <span aria-hidden="true" className="inline-block rtl:-scale-x-100">←</span> {monthLabel(addMonths(month, -1))}
          </Link>
          {month < current && (
            <Link href={`/admin/finances?mois=${addMonths(month, 1)}`} className={nav}>
              {monthLabel(addMonths(month, 1))} <span aria-hidden="true" className="inline-block rtl:-scale-x-100">→</span>
            </Link>
          )}
          <a href={`/api/admin/finances/export?du=${month}&au=${month}`} className="inline-flex h-11 items-center gap-2 rounded-sm border border-ink bg-white px-4 font-semibold hover:bg-surface-2" data-testid="month-csv">
            <Download className="size-4" aria-hidden="true" />
            {x.csv}
          </a>
          <span className={`rounded-full px-3 py-1 text-caption font-semibold ${o.closed ? "bg-ink text-white" : "bg-surface-2"}`} data-testid="month-status">
            {o.closed ? fin.closed : fin.open}
          </span>
        </nav>

        <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="sigma-title">
          <h2 id="sigma-title" className="text-title-s font-semibold">
            {x.sigma}
          </h2>
          <dl className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="month-totals">
            {[
              [x.gross, o.totals.grossCents],
              [x.commission, o.totals.commissionCents],
              [x.cleaningSigma, o.totals.cleaningSigmaCents],
              [x.rental, o.totals.sigmaRentalCents],
              [x.margin, o.totals.serviceMarginCents],
              [x.expensesSigma, o.totals.expensesSigmaCents],
              [x.tax, o.totals.touristTaxCents],
              [x.result, o.totals.sigmaResultCents],
            ].map(([k, v]) => (
              <div key={k as string}>
                <dt className="text-caption text-ink-muted">{k}</dt>
                <dd className="font-semibold">{mad(v as number)}</dd>
              </div>
            ))}
          </dl>
          {o.totals.adjustmentsAfterClosingCents !== 0 && (
            <p className="mt-3 text-caption text-ink-muted">{fill(x.adjustments, { amount: mad(o.totals.adjustmentsAfterClosingCents) })}</p>
          )}
          <p className="mt-3 text-caption text-ink-muted">{x.estimates}</p>
          <div className="mt-4">
            <MonthClosing month={month} label={label} closed={o.closed} closable={o.closable} warnings={warnings} t={fin.forms} />
          </div>
        </section>

        <section aria-labelledby="owners-title">
          <h2 id="owners-title" className="mb-3 text-title-s font-semibold">
            {x.perOwner}
          </h2>
          <div className="overflow-x-auto rounded-lg border border-line bg-white">
            <table className="w-full min-w-[960px] text-body" data-testid="owners-table">
              <thead>
                <tr className="border-b border-line text-start text-caption text-ink-muted">
                  <th className="px-3 py-2 text-start font-medium">{x.owner}</th>
                  {HEAD.map((h) => (
                    <th key={h} className="px-3 py-2 text-end font-medium">
                      {x.head[h]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {o.owners.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-3 py-4 text-ink-muted">
                      {x.noEntry}
                    </td>
                  </tr>
                )}
                {o.owners.map((w) => (
                  <tr key={w.ownerId} className="border-t border-line-soft" data-testid="owner-row" data-owner={w.ownerId}>
                    <td className="px-3 py-2">
                      {w.ownerName}
                      <span className="block text-caption text-ink-muted">{fill(x.listings, { n: w.listings })}</span>
                    </td>
                    <Totals t={w.totals} projectedRent={w.projectedRentCents} locale={locale} projected={x.projected} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="listings-title">
          <h2 id="listings-title" className="mb-3 text-title-s font-semibold">
            {x.perListing}
          </h2>
          <div className="overflow-x-auto rounded-lg border border-line bg-white">
            <table className="w-full min-w-[960px] text-body" data-testid="listings-table">
              <thead>
                <tr className="border-b border-line text-start text-caption text-ink-muted">
                  <th className="px-3 py-2 text-start font-medium">{x.listing}</th>
                  {HEAD.map((h) => (
                    <th key={h} className="px-3 py-2 text-end font-medium">
                      {x.head[h]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {o.listings.map((l) => (
                  <tr key={l.listingId} className="border-t border-line-soft" data-testid="listing-row" data-listing={l.listingId}>
                    <td className="px-3 py-2">
                      {l.title}
                      <span className="block text-caption text-ink-muted">
                        {fin.management[l.managementType]} · {l.ownerName}
                      </span>
                    </td>
                    <Totals t={l.totals} projectedRent={l.projectedRentCents} locale={locale} projected={x.projected} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {incomplete.length > 0 && (
          <section aria-labelledby="incomplete-title" data-testid="incomplete-splits">
            <h2 id="incomplete-title" className="mb-3 text-title-s font-semibold">
              {x.toComplete}
            </h2>
            <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white">
              {incomplete.map((r) => (
                <li key={r.bookingId} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <span>
                    {r.listingTitle} · {st.bookings.source[r.source]} {r.externalRef ?? ""}
                    {fill(st.messaging.stay, { from: day(r.checkIn), to: day(r.checkOut) })}
                    <span className="block text-caption text-error">{fin.splitStatus[r.status]}</span>
                  </span>
                  <Link href={`/admin/reservations/${r.bookingId}`} className="font-semibold underline underline-offset-2">
                    {x.complete}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </AdminPage>
  );
}
