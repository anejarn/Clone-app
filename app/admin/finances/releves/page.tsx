import { Download, Eye, FileText } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { FinanceTabs, mad as madOf } from "@/components/admin/finances/FinanceViews";
import { GenerateStatementsButton, PayoutForm, RegenerateButton, ReversePayoutButton } from "@/components/admin/finances/StatementForms";
import { todayInTimeZone } from "@/lib/dates";
import { addMonths, FINANCE_TIMEZONE, isMonth, localMonth } from "@/lib/finance/months";
import { fill, staffDate, staffDateTime, staffMessages, staffMonth } from "@/lib/i18n/staff";
import { isolate } from "@/lib/i18n/staff/text";
import { centimesToDirhams } from "@/lib/money";
import { requireAdminPage } from "@/lib/server/authz";
import { monthOverview } from "@/lib/server/finance/ledger";
import { monthStatements } from "@/lib/server/finance/statements";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Relevés propriétaires");

/**
 * Owners' monthly statements (Lot 6b, ADMIN): per owner, the overview's net due, the stored statement (every version),
 * the PDF, a provisional preview while the month is open, and the transfers made (« Virement effectué »).
 */
export default function Page({ searchParams }: PageProps<"/admin/finances/releves">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requireAdminPage("/admin/finances");
  const locale = access.user.locale ?? "fr";
  const fin = staffMessages(locale).finances;
  const x = fin.statements;
  const ft = fin.forms;
  const mad = (c: number) => madOf(c, locale);
  const day = (iso: string) => staffDate(new Date(`${iso}T00:00:00Z`), locale);
  const dt = (iso: string) => staffDateTime(new Date(iso), locale);
  const monthLabel = (m: string) => staffMonth(new Date(`${m}-01T00:00:00Z`), locale);
  const sp = await searchParams;
  const current = localMonth(new Date());
  const month = isMonth(sp.mois) ? sp.mois : addMonths(current, -1);
  const [o, rows] = await Promise.all([monthOverview(access.organizationId, month), monthStatements(access.organizationId, month)]);
  const label = monthLabel(month);
  const netDue = new Map(o.owners.map((w) => [w.ownerId, w.totals.netDueOwnerCents + w.projectedRentCents]));
  const today = todayInTimeZone(FINANCE_TIMEZONE).toISOString().slice(0, 10);
  const nav = "inline-flex h-11 items-center rounded-sm border border-line bg-white px-4 font-medium hover:bg-surface-2";
  const hasStatements = rows.some((r) => r.latest);
  return (
    <AdminPage title={fill(x.title, { month: label })} intro={x.intro} locale={locale}>
      <FinanceTabs current="/admin/finances/releves" locale={locale} />
      <div className="space-y-6">
        <nav aria-label={fin.monthNav} className="flex flex-wrap items-center gap-3">
          <Link href={`/admin/finances/releves?mois=${addMonths(month, -1)}`} className={nav}>
            <span aria-hidden="true" className="inline-block rtl:-scale-x-100">←</span> {monthLabel(addMonths(month, -1))}
          </Link>
          {month < current && (
            <Link href={`/admin/finances/releves?mois=${addMonths(month, 1)}`} className={nav}>
              {monthLabel(addMonths(month, 1))} <span aria-hidden="true" className="inline-block rtl:-scale-x-100">→</span>
            </Link>
          )}
          <span className={`rounded-full px-3 py-1 text-caption font-semibold ${o.closed ? "bg-ink text-white" : "bg-surface-2"}`} data-testid="statements-month-status">
            {o.closed ? fin.closed : fin.open}
          </span>
        </nav>

        <section className="space-y-3 rounded-lg border border-line bg-white p-4 md:p-6">
          {o.closed ? (
            <div className="flex flex-wrap items-start gap-3">
              <GenerateStatementsButton month={month} label={label} t={ft} />
              {hasStatements && (
                <a href={`/api/admin/finances/statements/mois?mois=${month}`} className={`${nav} gap-2`} data-testid="statements-all">
                  <Download className="size-4" aria-hidden="true" />
                  {x.all}
                </a>
              )}
            </div>
          ) : (
            <p className="text-ink-muted">
              {x.openMonth}
              <Link href={`/admin/finances?mois=${month}`} className="font-semibold underline underline-offset-2">
                {x.overview}
              </Link>
              {x.openMonthEnd}
            </p>
          )}
        </section>

        {rows.length === 0 ? (
          <p className="rounded-lg border border-line bg-white p-4 text-ink-muted">{x.none}</p>
        ) : (
          <ul className="space-y-4" data-testid="statement-rows">
            {rows.map((r) => (
              <li key={r.ownerId} className="space-y-3 rounded-lg border border-line bg-white p-4 md:p-6" data-testid="statement-row" data-owner={r.ownerId}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-title-s font-semibold">{r.ownerName}</h2>
                    <p className="text-caption text-ink-muted">
                      {x.netDue}
                      <span data-testid="overview-net-due">{mad(netDue.get(r.ownerId) ?? 0)}</span>
                    </p>
                  </div>
                  <a href={`/api/admin/finances/statements/apercu?mois=${month}&proprietaire=${r.ownerId}`} className={`${nav} gap-2`} data-testid="statement-preview">
                    <Eye className="size-4" aria-hidden="true" />
                    {o.closed ? x.preview : x.previewProvisional}
                  </a>
                </div>
                {r.latest ? (
                  <div className="flex flex-wrap items-center gap-3" data-testid="statement-latest" data-version={r.latest.version}>
                    <a href={`/api/finances/statements/${r.latest.id}`} className="inline-flex h-11 items-center gap-2 rounded-sm bg-brand px-4 font-semibold text-white hover:bg-brand-strong" data-testid="statement-pdf">
                      <FileText className="size-4" aria-hidden="true" />
                      {fill(x.version, { version: r.latest.version })}
                    </a>
                    <span className="text-caption text-ink-muted">
                      {fill(x.generated, { date: dt(r.latest.generatedAt) })}
                      <span data-testid="statement-net-due">{mad(r.latest.netDueCents)}</span>
                      {x.balance}
                      <span data-testid="statement-balance">{mad(r.latest.balanceCents)}</span>
                    </span>
                    {o.closed && <RegenerateButton ownerId={r.ownerId} month={month} ownerName={r.ownerName} t={ft} />}
                  </div>
                ) : (
                  <p className="text-caption text-ink-muted">{o.closed ? x.notYet : x.notYetOpen}</p>
                )}
                {r.history.length > 1 && (
                  <details className="text-caption">
                    <summary className="cursor-pointer">{fill(x.previous, { n: r.history.length - 1 })}</summary>
                    <ul className="mt-1 space-y-1">
                      {r.history.slice(1).map((h) => (
                        <li key={h.id}>
                          <a href={`/api/finances/statements/${h.id}`} className="underline underline-offset-2">
                            {fill(x.versionN, { version: h.version })}
                          </a>
                          {fill(x.previousLine, { date: dt(h.generatedAt), amount: mad(h.netDueCents) })}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {r.payouts.length > 0 && (
                  <ul className="space-y-1 text-caption" data-testid="payouts">
                    {r.payouts.map((p) => (
                      <li key={p.id} className={`flex flex-wrap items-center gap-2 ${p.reversed ? "text-ink-muted line-through" : ""}`} data-testid="payout">
                        {fill(x.payout, { date: day(p.paidOn), ref: isolate(p.reference, locale), amount: mad(p.amountCents) })}
                        {p.reversed ? <span className="no-underline">{fill(x.reversed, { reason: p.reversed.reason })}</span> : <ReversePayoutButton id={p.id} t={ft} />}
                      </li>
                    ))}
                  </ul>
                )}
                {r.latest && (
                  <>
                    {r.leftToPayCents !== null && r.leftToPayCents > 0 && (
                      <p className="text-caption">
                        {x.leftToPay}
                        <strong data-testid="left-to-pay">{mad(r.leftToPayCents)}</strong>
                      </p>
                    )}
                    <PayoutForm t={ft} ownerId={r.ownerId} month={month} today={today} defaultAmount={r.leftToPayCents && r.leftToPayCents > 0 ? centimesToDirhams(r.leftToPayCents) : ""} />
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </AdminPage>
  );
}
