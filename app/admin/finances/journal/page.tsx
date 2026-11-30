import { Download } from "lucide-react";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { AdjustmentForm } from "@/components/admin/finances/FinanceForms";
import { EntriesTable, FinanceTabs, monthText } from "@/components/admin/finances/FinanceViews";
import { fill, plural, staffMessages } from "@/lib/i18n/staff";
import { addMonths, isMonth, localMonth } from "@/lib/finance/months";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { entryViews } from "@/lib/server/finance/bookings";
import { closedMonthList, journalWhere, recentMonths } from "@/lib/server/finance/ledger";
import { ID_RE } from "@/lib/server/schemas";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Journal financier");

const PAGE = 300;

/** The journal of every financial operation (ADMIN), filters, CSV exports, manual adjustments. */
export default function Page({ searchParams }: PageProps<"/admin/finances/journal">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requireAdminPage("/admin/finances");
  const { organizationId } = access;
  const locale = access.user.locale ?? "fr";
  const st = staffMessages(locale);
  const fin = st.finances;
  const x = fin.journal;
  const sp = await searchParams;
  const current = localMonth(new Date());
  const from = isMonth(sp.du) ? sp.du : addMonths(current, -1);
  const to = isMonth(sp.au) && sp.au >= from ? sp.au : current;
  const listingId = typeof sp.bien === "string" && ID_RE.test(sp.bien) ? sp.bien : undefined;
  const ownerId = typeof sp.proprietaire === "string" && ID_RE.test(sp.proprietaire) ? sp.proprietaire : undefined;
  const f = { from, to, listingId, ownerId };
  const [rows, count, listings, owners, closed] = await Promise.all([
    db.financialEntry.findMany({ where: journalWhere(organizationId, f), orderBy: { seq: "desc" }, take: PAGE }),
    db.financialEntry.count({ where: journalWhere(organizationId, f) }),
    db.listing.findMany({ where: { organizationId }, select: { id: true, title: true }, orderBy: { title: "asc" } }),
    db.user.findMany({ where: { organizationId, role: "OWNER" }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    closedMonthList(organizationId),
  ]);
  const entries = await entryViews(rows);
  const months = recentMonths(new Date(), 24);
  const openMonths = months.filter((m) => !closed.includes(m));
  const qs = new URLSearchParams({ du: from, au: to, ...(listingId && { bien: listingId }), ...(ownerId && { proprietaire: ownerId }) });
  const input = "h-11 rounded-sm border border-ink-faint bg-white px-3";
  return (
    <AdminPage title={st.titles["Journal financier"]} intro={x.intro} locale={locale}>
      <FinanceTabs current="/admin/finances/journal" locale={locale} />
      <div className="space-y-6">
        <form method="get" className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-white p-4" aria-label={x.filters}>
          <label className="text-micro font-medium">
            {x.from}
            <select name="du" defaultValue={from} className={`${input} mt-1 block`}>
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthText(m, locale)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-micro font-medium">
            {x.to}
            <select name="au" defaultValue={to} className={`${input} mt-1 block`}>
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthText(m, locale)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-micro font-medium">
            {x.listing}
            <select name="bien" defaultValue={listingId ?? ""} className={`${input} mt-1 block max-w-64`}>
              <option value="">{x.all}</option>
              {listings.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                </option>
              ))}
            </select>
          </label>
          <label className="text-micro font-medium">
            {x.owner}
            <select name="proprietaire" defaultValue={ownerId ?? ""} className={`${input} mt-1 block`}>
              <option value="">{x.all}</option>
              {owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="h-11 rounded-sm bg-ink px-4 font-semibold text-white">
            {x.filter}
          </button>
        </form>
        <div className="flex flex-wrap gap-3">
          <a href={`/api/admin/finances/export?${qs}`} className="inline-flex h-11 items-center gap-2 rounded-sm border border-ink bg-white px-4 font-semibold hover:bg-surface-2" data-testid="journal-csv">
            <Download className="size-4" aria-hidden="true" />
            {x.csv}
          </a>
          <a href={`/api/admin/finances/export?${qs}&format=machine`} className="inline-flex h-11 items-center gap-2 rounded-sm border border-line bg-white px-4 font-medium hover:bg-surface-2" data-testid="journal-csv-machine">
            <Download className="size-4" aria-hidden="true" />
            {x.csvMachine}
          </a>
        </div>
        <p className="text-caption text-ink-muted" data-testid="journal-count">
          {plural(x.count, count, locale)}
          {count > PAGE ? fill(x.latestOnly, { max: PAGE }) : ""}
          {fill(x.closedMonths, { months: closed.length ? closed.map((m) => monthText(m, locale)).join(", ") : x.noneClosed })}
        </p>
        <EntriesTable entries={entries} locale={locale} />
        {openMonths.length > 0 && <AdjustmentForm listings={listings} months={openMonths} t={fin.forms} />}
      </div>
    </AdminPage>
  );
}
