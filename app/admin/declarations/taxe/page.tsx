import { Download } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { isoDay } from "@/lib/admin/calendar";
import { requireAdminPage } from "@/lib/server/authz";
import { monthlyTaxReport } from "@/lib/server/declarations/tax";
import { capturesToday } from "@/lib/server/declarations/travelers";
import { taxAmount } from "@/components/admin/declarations/TaxSummary";
import { fill, staffMonth, staffMessages, type StaffLocale } from "@/lib/i18n/staff";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Taxe de séjour");

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const monthLabel = (m: string, locale: StaffLocale) => staffMonth(new Date(`${m}-01T00:00:00Z`), locale);
const shift = (m: string, n: number) => {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1));
  return isoDay(d).slice(0, 7);
};

/** The month's taxe de séjour by home (ADMIN), from the stays' snapshots, with its CSV export. */
export default function Page({ searchParams }: PageProps<"/admin/declarations/taxe">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requireAdminPage("/admin/declarations");
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale);
  const x = t.declarations.tax;
  const sp = await searchParams;
  const month = typeof sp.mois === "string" && MONTH_RE.test(sp.mois) ? sp.mois : isoDay(capturesToday()).slice(0, 7);
  const report = await monthlyTaxReport(access.organizationId, month);
  return (
    <AdminPage
      title={fill(x.title, { month: monthLabel(month, locale) })}
      locale={locale}
      intro={
        <>
          <Link href="/admin/declarations" className="underline underline-offset-2">
            {t.titles["Déclarations"]}
          </Link>{" "}
          · {x.intro}
        </>
      }
    >
      <div className="space-y-4">
        <nav aria-label={x.month} className="flex flex-wrap gap-3">
          <Link href={`/admin/declarations/taxe?mois=${shift(month, -1)}`} className="inline-flex h-11 items-center rounded-sm border border-line bg-white px-4 font-medium hover:bg-surface-2">
            {locale === "ar" ? "→" : "←"} {monthLabel(shift(month, -1), locale)}
          </Link>
          <Link href={`/admin/declarations/taxe?mois=${shift(month, 1)}`} className="inline-flex h-11 items-center rounded-sm border border-line bg-white px-4 font-medium hover:bg-surface-2">
            {monthLabel(shift(month, 1), locale)} {locale === "ar" ? "←" : "→"}
          </Link>
          <a href={`/api/admin/declarations/taxe?mois=${month}`} className="inline-flex h-11 items-center gap-2 rounded-sm border border-ink bg-white px-4 font-semibold hover:bg-surface-2" data-testid="tax-report-csv">
            <Download className="size-4" aria-hidden="true" />
            {t.declarations.exportCsv}
          </a>
        </nav>
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full min-w-[640px] text-body" data-testid="tax-report">
            <thead>
              <tr className="border-b border-line text-start text-caption text-ink-muted">
                <th className="px-4 py-2 font-medium">{x.property}</th>
                <th className="px-4 py-2 font-medium">{x.stays}</th>
                <th className="px-4 py-2 font-medium">{x.nights}</th>
                <th className="px-4 py-2 font-medium">{x.taxable}</th>
                <th className="px-4 py-2 text-end font-medium">{x.tax}</th>
              </tr>
            </thead>
            <tbody>
              {report.rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-4 text-ink-muted">
                    {x.none}
                  </td>
                </tr>
              )}
              {report.rows.map((r) => (
                <tr key={r.listingId} className="border-t border-line-soft" data-testid="tax-report-row" data-listing={r.listingId}>
                  <td className="px-4 py-2">
                    {r.listingTitle}
                    {(r.estimated > 0 || r.missingRateNights > 0) && (
                      <span className="block text-caption text-ink-muted">
                        {r.estimated > 0 && fill(x.estimated, { n: r.estimated })}
                        {r.estimated > 0 && r.missingRateNights > 0 && " · "}
                        {r.missingRateNights > 0 && <span className="text-error">{fill(x.noRate, { n: r.missingRateNights })}</span>}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2">{r.stays}</td>
                  <td className="px-4 py-2">{r.nights}</td>
                  <td className="px-4 py-2">{r.taxableGuestNights}</td>
                  <td className="px-4 py-2 text-end font-medium">{taxAmount(r.totalCents, locale)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-line font-semibold">
                <td className="px-4 py-2" colSpan={4}>
                  {x.total}
                </td>
                <td className="px-4 py-2 text-end" data-testid="tax-report-total">
                  {taxAmount(report.totalCents, locale)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </AdminPage>
  );
}
