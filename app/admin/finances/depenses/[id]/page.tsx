import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ExpenseButtons, ExpenseForm, ReceiptUpload } from "@/components/admin/finances/FinanceForms";
import { EntriesTable, FinanceTabs, mad as madOf } from "@/components/admin/finances/FinanceViews";
import { AuditList } from "@/components/admin/users/AuditList";
import { todayInTimeZone } from "@/lib/dates";
import { FINANCE_TIMEZONE } from "@/lib/finance/months";
import { centimesToDirhams } from "@/lib/money";
import { fill, staffDate, staffDateTime, staffMessages } from "@/lib/i18n/staff";
import { recentAudit } from "@/lib/server/audit";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { entryViews } from "@/lib/server/finance/bookings";
import { getExpense } from "@/lib/server/finance/expenses";
import { ID_RE } from "@/lib/server/schemas";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Dépense");

export default function Page({ params }: PageProps<"/admin/finances/depenses/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAdminPage("/admin/finances");
  const { organizationId } = access;
  const locale = access.user.locale ?? "fr";
  const st = staffMessages(locale);
  const fin = st.finances;
  const x = fin.expense;
  const mad = (c: number) => madOf(c, locale);
  const { id } = await params;
  const e = ID_RE.test(id) ? await getExpense(organizationId, id) : null;
  if (!e) notFound();
  const [entries, history, listings] = await Promise.all([
    db.financialEntry.findMany({ where: { organizationId, expenseId: e.id }, orderBy: { seq: "asc" } }).then(entryViews),
    recentAudit(organizationId, { targetId: e.id }),
    db.listing.findMany({ where: { organizationId }, select: { id: true, title: true }, orderBy: { title: "asc" } }),
  ]);
  const today = todayInTimeZone(FINANCE_TIMEZONE).toISOString().slice(0, 10);
  const receiptUrl = `/api/finances/expenses/${e.id}/receipt`;
  return (
    <AdminPage
      title={e.description}
      intro={
        <>
          <Link href="/admin/finances/depenses" className="underline underline-offset-2">
            {fin.tabs.expenses}
          </Link>{" "}
          · {e.listingTitle}
        </>
      }
      locale={locale}
    >
      <FinanceTabs current="/admin/finances/depenses" locale={locale} />
      <div className="space-y-5">
        <section className="rounded-lg border border-line bg-white p-4 md:p-6" data-testid="expense-detail" data-status={e.status}>
          <p className="text-title-s font-semibold">
            {fill(x.ttc, { amount: mad(e.amountCents) })} · <span data-testid="expense-status">{fin.expenseStatus[e.status]}</span>
            {e.approvalStatus !== "NOT_REQUIRED" && (
              <span data-testid="expense-approval">
                {" "}
                · {fin.approval[e.approvalStatus]}
                {e.approvalNote && ` (« ${e.approvalNote} »)`}
              </span>
            )}
          </p>
          <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <dt className="text-caption text-ink-muted">{x.date}</dt>
              <dd>{staffDate(new Date(`${e.date}T00:00:00Z`), locale)}</dd>
            </div>
            <div>
              <dt className="text-caption text-ink-muted">{x.category}</dt>
              <dd>{fin.expenseCategory[e.category]}</dd>
            </div>
            <div>
              <dt className="text-caption text-ink-muted">{x.supplier}</dt>
              <dd>{e.supplier || "—"}</dd>
            </div>
            <div>
              <dt className="text-caption text-ink-muted">{x.payment}</dt>
              <dd>
                {fin.payer[e.paidBy]} · {e.rebillToOwner ? fill(x.rebilledTo, { name: e.ownerName ?? x.theOwner }) : x.sigma}
              </dd>
            </div>
            {e.ticketId && (
              <div>
                <dt className="text-caption text-ink-muted">{x.ticket}</dt>
                <dd>
                  <Link href={`/admin/pannes/${e.ticketId}`} className="underline underline-offset-2">
                    {x.seeTicket}
                  </Link>
                </dd>
              </div>
            )}
            <div>
              <dt className="text-caption text-ink-muted">{x.receipt}</dt>
              <dd data-testid="expense-receipt">
                {e.receipt ? (
                  <a href={receiptUrl} target="_blank" rel="noopener" className="underline underline-offset-2">
                    {fill(x.openReceipt, { type: e.receipt.contentType === "application/pdf" ? x.pdf : x.photo, size: Math.ceil(e.receipt.size / 1024) })}
                  </a>
                ) : (
                  x.noReceipt
                )}
              </dd>
            </div>
          </dl>
          {e.validatedAt && <p className="mt-3 text-caption text-ink-muted">{fill(x.validatedOn, { date: staffDateTime(new Date(e.validatedAt), locale) })}</p>}
          {e.reversedAt && (
            <p className="mt-1 text-caption text-ink-muted">
              {fill(x.reversedOn, { date: staffDateTime(new Date(e.reversedAt), locale), reason: e.reversalReason ?? "" })}
            </p>
          )}
          <div className="mt-4 space-y-4">
            {(e.status === "DRAFT" || (e.status === "VALIDATED" && !e.receipt)) && <ReceiptUpload expenseId={e.id} replace={!!e.receipt} t={fin.forms} />}
            {e.status !== "REVERSED" && <ExpenseButtons expenseId={e.id} status={e.status} t={fin.forms} />}
            {e.status !== "DRAFT" && (
              <Link href="/admin/finances/depenses#nouvelle" className="inline-block text-caption underline underline-offset-2">
                {x.corrected}
              </Link>
            )}
          </div>
        </section>
        {e.status === "DRAFT" && (
          <ExpenseForm
            listings={listings}
            today={today}
            expenseId={e.id}
            t={fin.forms}
            categories={fin.expenseCategory}
            defaults={{ listingId: e.listingId, date: e.date, category: e.category, description: e.description, supplier: e.supplier, amount: centimesToDirhams(e.amountCents), paidBy: e.paidBy, rebillToOwner: e.rebillToOwner ? "on" : "", ticketId: e.ticketId ?? "" }}
          />
        )}
        <section aria-labelledby="entries-title">
          <h2 id="entries-title" className="mb-3 text-title-s font-semibold">
            {x.entries}
          </h2>
          <EntriesTable entries={entries} testId="expense-ledger" locale={locale} />
        </section>
        <section aria-labelledby="history-title">
          <h2 id="history-title" className="mb-3 text-title-s font-semibold">
            {x.history}
          </h2>
          <AuditList entries={history} locale={locale} />
        </section>
      </div>
    </AdminPage>
  );
}
