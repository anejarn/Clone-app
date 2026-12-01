import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { box, SyndicTabs } from "@/components/admin/syndic/SyndicTabs";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffDate, staffMad } from "@/lib/i18n/staff";
import { db } from "@/lib/server/db";
import { EXPENSE_CATEGORIES, listInvoices, PAYMENT_METHODS } from "@/lib/server/syndic/accounts";
import { todayIso } from "@/lib/server/syndic/common";
import { requireAdminPage } from "@/lib/server/authz";
import { staffCopro } from "@/lib/server/syndic/staff-context";
import { staffTitle } from "@/lib/server/staff-metadata";
import { addInvoiceAction, deleteInvoiceAction, markInvoicePaidAction } from "../../actions";

export const generateMetadata = staffTitle("Copropriété");

/**
 * Supplier invoices of a copropriété (V2-5): scanned PDF or photo, category, budget line, paid or not. They are the
 * copropriété's actual expenses (budget vs actual, regularisation) and are visible to its copropriétaires.
 */
export default function Page(props: PageProps<"/admin/syndic/[id]/factures">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/syndic/[id]/factures">) {
  const { id } = await params;
  const { access, locale, t, copro } = await staffCopro(await requireAdminPage("/admin/syndic"), id);
  const [invoices, lines] = await Promise.all([
    listInvoices(access.organizationId, id),
    db.coproBudgetLine.findMany({ where: { organizationId: access.organizationId, budget: { coproprieteId: id, status: { not: "CLOSED" } } }, select: { id: true, label: true, budget: { select: { year: true } } }, orderBy: [{ budget: { year: "desc" } }, { createdAt: "asc" }] }),
  ]);
  const v = t.invoices;
  return (
    <AdminPage title={copro.name} locale={locale}>
      <SyndicTabs coproId={id} active="invoices" t={t} />
      <details className={`${box} mb-6`}>
        <summary className="cursor-pointer font-semibold">{v.add}</summary>
        <ActionForm action={addInvoiceAction.bind(null, id)} submit={v.save} className="mt-3 grid gap-2 sm:grid-cols-2" testId="syndic-add-invoice">
          <div>
            <label htmlFor="supplier" className={labelClass}>
              {v.supplier}
            </label>
            <input id="supplier" name="supplier" required maxLength={160} className={fieldClass} />
          </div>
          <div>
            <label htmlFor="number" className={labelClass}>
              {v.number}
            </label>
            <input id="number" name="number" maxLength={60} className={fieldClass} />
          </div>
          <div>
            <label htmlFor="date" className={labelClass}>
              {v.date}
            </label>
            <input id="date" name="date" type="date" defaultValue={todayIso()} required className={fieldClass} />
          </div>
          <div>
            <label htmlFor="amount" className={labelClass}>
              {v.amount}
            </label>
            <input id="amount" name="amount" inputMode="decimal" required className={fieldClass} />
          </div>
          <div>
            <label htmlFor="category" className={labelClass}>
              {v.category}
            </label>
            <select id="category" name="category" className={fieldClass}>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t.category[c]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="budgetLineId" className={labelClass}>
              {v.line}
            </label>
            <select id="budgetLineId" name="budgetLineId" className={fieldClass} defaultValue="">
              <option value="">{v.noLine}</option>
              {lines.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.budget.year} · {l.label}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="description" className={labelClass}>
              {v.description}
            </label>
            <input id="description" name="description" maxLength={500} className={fieldClass} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="file" className={labelClass}>
              {v.file}
            </label>
            <input id="file" name="file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="block w-full text-caption" />
          </div>
        </ActionForm>
      </details>
      {invoices.length === 0 ? (
        <p className={box}>{v.none}</p>
      ) : (
        <ul className="space-y-2" data-testid="syndic-invoices">
          {invoices.map((i) => (
            <li key={i.id} className={box}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">
                    {i.supplier}
                    {i.number && <span className="font-normal text-ink-muted"> · {i.number}</span>}
                  </p>
                  <p className="text-caption">
                    {t.category[i.category]} · {staffDate(i.invoiceDate, locale)}
                    {i.budgetLine && <> · {i.budgetLine.label}</>}
                  </p>
                  {i.description && <p className="text-caption text-ink-muted">{i.description}</p>}
                  <p className="text-caption">{i.paidOn && i.paidMethod ? fill(v.paid, { date: staffDate(i.paidOn, locale), method: t.method[i.paidMethod] }) : v.unpaid}</p>
                </div>
                <div className="text-end">
                  <p className="font-semibold">{staffMad(i.amountCents, locale)}</p>
                  {i.fileId && (
                    <a href={`/admin/syndic/fichiers/${i.fileId}`} className="text-caption underline" target="_blank" rel="noopener">
                      {v.open}
                    </a>
                  )}
                </div>
              </div>
              {!i.paidOn && (
                <div className="mt-2 flex flex-wrap items-end gap-4">
                  <ActionForm action={markInvoicePaidAction.bind(null, id, i.id)} submit={v.markPaid} variant="outline" className="flex flex-wrap items-end gap-2">
                    <div>
                      <label htmlFor={`p-${i.id}`} className={labelClass}>
                        {v.paidOn}
                      </label>
                      <input id={`p-${i.id}`} name="paidOn" type="date" defaultValue={todayIso()} className={fieldClass} />
                    </div>
                    <select name="method" aria-label={t.payments.method} className={`${fieldClass} w-36`}>
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {t.method[m]}
                        </option>
                      ))}
                    </select>
                  </ActionForm>
                  <ActionForm action={deleteInvoiceAction.bind(null, id, i.id)} submit={v.delete} variant="link" confirmText={v.confirmDelete} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </AdminPage>
  );
}
