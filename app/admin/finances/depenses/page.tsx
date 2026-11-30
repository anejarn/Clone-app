import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ExpenseForm } from "@/components/admin/finances/FinanceForms";
import { FinanceTabs, mad as madOf, monthText } from "@/components/admin/finances/FinanceViews";
import { todayInTimeZone } from "@/lib/dates";
import { FINANCE_TIMEZONE, isMonth } from "@/lib/finance/months";
import { fill, staffDate, staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { listExpenses, ticketPrefill, ticketProposals } from "@/lib/server/finance/expenses";
import { ID_RE } from "@/lib/server/schemas";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Dépenses");

/** Expenses of the homes (ADMIN): new expense with its receipt, the list, breakdowns to rebill. */
export default function Page({ searchParams }: PageProps<"/admin/finances/depenses">) {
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
  const x = fin.expenses;
  const mad = (c: number) => madOf(c, locale);
  const sp = await searchParams;
  const month = isMonth(sp.mois) ? sp.mois : undefined;
  const fromTicket = typeof sp.panne === "string" && ID_RE.test(sp.panne) ? await ticketPrefill(organizationId, sp.panne) : null;
  const [expenses, proposals, listings] = await Promise.all([
    listExpenses(organizationId, { month }),
    ticketProposals(organizationId),
    db.listing.findMany({ where: { organizationId }, select: { id: true, title: true }, orderBy: { title: "asc" } }),
  ]);
  const today = todayInTimeZone(FINANCE_TIMEZONE).toISOString().slice(0, 10);
  return (
    <AdminPage title={st.titles["Dépenses"]} intro={x.intro} locale={locale}>
      <FinanceTabs current="/admin/finances/depenses" locale={locale} />
      <div className="space-y-6">
        {proposals.length > 0 && (
          <section aria-labelledby="proposals-title" className="rounded-lg border border-line bg-white p-4 md:p-6" data-testid="ticket-proposals">
            <h2 id="proposals-title" className="text-title-s font-semibold">
              {x.proposals}
            </h2>
            <ul className="mt-3 divide-y divide-line-soft">
              {proposals.map((p) => (
                <li key={p.ticketId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    {p.title} · {p.listingTitle} · {mad(p.costCents)}
                  </span>
                  <Link href={`/admin/finances/depenses?panne=${p.ticketId}#nouvelle`} className="font-semibold underline underline-offset-2">
                    {x.createExpense}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div id="nouvelle">
          <ExpenseForm key={fromTicket?.ticketId ?? "new"} listings={listings} today={today} defaults={fromTicket ?? {}} t={fin.forms} categories={fin.expenseCategory} />
        </div>
        <section aria-labelledby="list-title">
          <h2 id="list-title" className="mb-3 text-title-s font-semibold">
            {month ? fill(x.ofMonth, { month: monthText(month, locale) }) : x.latest}
          </h2>
          <div className="overflow-x-auto rounded-lg border border-line bg-white">
            <table className="w-full min-w-[800px] text-body" data-testid="expenses-table">
              <thead>
                <tr className="border-b border-line text-start text-caption text-ink-muted">
                  <th className="px-3 py-2 text-start font-medium">{x.date}</th>
                  <th className="px-3 py-2 text-start font-medium">{x.listing}</th>
                  <th className="px-3 py-2 text-start font-medium">{x.expense}</th>
                  <th className="px-3 py-2 text-start font-medium">{x.payment}</th>
                  <th className="px-3 py-2 text-start font-medium">{x.status}</th>
                  <th className="px-3 py-2 text-end font-medium">{x.amount}</th>
                </tr>
              </thead>
              <tbody>
                {expenses.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-4 text-ink-muted">
                      {x.none}
                    </td>
                  </tr>
                )}
                {expenses.map((e) => (
                  <tr key={e.id} className="border-t border-line-soft" data-testid="expense-row" data-status={e.status}>
                    <td className="px-3 py-2">{staffDate(new Date(`${e.date}T00:00:00Z`), locale)}</td>
                    <td className="px-3 py-2">{e.listingTitle}</td>
                    <td className="px-3 py-2">
                      <Link href={`/admin/finances/depenses/${e.id}`} className="underline underline-offset-2">
                        {e.description}
                      </Link>
                      <span className="block text-caption text-ink-muted">
                        {fin.expenseCategory[e.category]}
                        {e.receipt ? x.withReceipt : x.withoutReceipt}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-caption">
                      {fin.payer[e.paidBy]}
                      <span className="block">{e.rebillToOwner ? x.rebilled : x.sigma}</span>
                    </td>
                    <td className="px-3 py-2">{fin.expenseStatus[e.status]}</td>
                    <td className="px-3 py-2 text-end font-medium">{mad(e.amountCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </AdminPage>
  );
}
