import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { box, SyndicTabs, tableClass, td, th } from "@/components/admin/syndic/SyndicTabs";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffMad, staffNumber } from "@/lib/i18n/staff";
import { budgetView, budgetYears, EXPENSE_CATEGORIES } from "@/lib/server/syndic/accounts";
import { todayIso } from "@/lib/server/syndic/common";
import { coproStructure } from "@/lib/server/syndic/setup";
import { requireAdminPage } from "@/lib/server/authz";
import { staffCopro } from "@/lib/server/syndic/staff-context";
import { staffTitle } from "@/lib/server/staff-metadata";
import { annualWorksFund } from "@/lib/syndic/allocation";
import { periodLabel } from "@/lib/syndic/params";
import { bpsText } from "@/lib/syndic/votes";
import { addBudgetLineAction, adoptBudgetAction, closeYearAction, createBudgetAction, deleteBudgetLineAction, issueCallAction, setWorksFundAction } from "../../actions";

export const generateMetadata = staffTitle("Copropriété");

/**
 * A year's provisional budget (V2-5): lines by category and key, the fonds de travaux rate, actual expenses (supplier
 * invoices) against it; once voted, its provisional calls period by period; at year-end, the regularisation.
 */
export default function Page(props: PageProps<"/admin/syndic/[id]/budget">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: PageProps<"/admin/syndic/[id]/budget">) {
  const { id } = await params;
  const sp = await searchParams;
  const { access, locale, t, copro } = await staffCopro(await requireAdminPage("/admin/syndic"), id);
  const years = await budgetYears(access.organizationId, id);
  const asked = Number(sp.annee);
  const year = Number.isInteger(asked) && asked >= 2000 && asked <= 2200 ? asked : (years[0] ?? Number(todayIso().slice(0, 4)));
  const [v, s] = await Promise.all([budgetView(access.organizationId, id, year), coproStructure(access.organizationId, id)]);
  const b = t.budget;
  const budget = v.budget;
  const draft = budget?.status === "DRAFT";
  return (
    <AdminPage title={copro.name} locale={locale}>
      <SyndicTabs coproId={id} active="budget" t={t} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="text-caption text-ink-muted">{b.year} :</span>
        {[...new Set([...years, year])].sort((x, y) => y - x).map((y) => (
          <Link key={y} href={`/admin/syndic/${id}/budget?annee=${y}`} aria-current={y === year ? "page" : undefined} className={`rounded-full px-3 py-1 text-caption font-semibold ${y === year ? "bg-ink text-white" : "border border-line bg-white"}`}>
            {y}
          </Link>
        ))}
        <a href={`/admin/syndic/${id}/export?annee=${year}`} className="ms-auto font-semibold underline" data-testid="syndic-export" title={b.exportHelp}>
          {fill(b.export, { year })}
        </a>
      </div>
      {!budget ? (
        <section className={`${box} mb-6`}>
          <p className="mb-3">{fill(b.none, { year })}</p>
          <ActionForm action={createBudgetAction.bind(null, id)} submit={b.create} className="flex flex-wrap items-end gap-3" testId="syndic-create-budget">
            <div>
              <label htmlFor="year" className={labelClass}>
                {b.createYear}
              </label>
              <input id="year" name="year" inputMode="numeric" defaultValue={year} className={`${fieldClass} w-28`} />
            </div>
            <label className="inline-flex min-h-11 items-center gap-2">
              <input type="checkbox" name="copy" defaultChecked={years.length > 0} className="size-5" />
              {b.copy}
            </label>
          </ActionForm>
        </section>
      ) : (
        <>
          <p className="mb-2 font-semibold" data-testid="syndic-budget-status">
            {fill(b.status, { status: t.budgetStatus[budget.status] })}
          </p>
          <section aria-labelledby="lines" className="mb-6">
            <h2 id="lines" className="mb-3 text-title-s font-semibold">
              {b.lines}
            </h2>
            <div className="overflow-x-auto rounded-lg border border-line bg-white">
              <table className={`${tableClass} min-w-[640px]`} data-testid="syndic-budget-lines">
                <thead>
                  <tr className="border-b border-line">
                    <th className={th}>{b.category}</th>
                    <th className={th}>{b.label}</th>
                    <th className={th}>{b.key}</th>
                    <th className={`${th} text-end`}>{b.amount}</th>
                    <th className={`${th} text-end`}>{b.actual}</th>
                    {draft && <th className={th} />}
                  </tr>
                </thead>
                <tbody>
                  {v.lines.length === 0 && (
                    <tr>
                      <td className={td} colSpan={6}>
                        {b.noLines}
                      </td>
                    </tr>
                  )}
                  {v.lines.map((l) => (
                    <tr key={l.id} className="border-b border-line-soft">
                      <td className={td}>{t.category[l.category]}</td>
                      <td className={td}>{l.label}</td>
                      <td className={td}>{l.keyName}</td>
                      <td className={`${td} text-end`}>{staffMad(l.amountCents, locale)}</td>
                      <td className={`${td} text-end ${l.actualCents > l.amountCents ? "font-semibold text-error" : ""}`}>{staffMad(l.actualCents, locale)}</td>
                      {draft && (
                        <td className={td}>
                          <ActionForm action={deleteBudgetLineAction.bind(null, id, budget.id, l.id)} submit={b.deleteLine} variant="link" />
                        </td>
                      )}
                    </tr>
                  ))}
                  <tr className="font-semibold">
                    <td className={td} colSpan={3}>
                      {b.total}
                    </td>
                    <td className={`${td} text-end`} data-testid="syndic-budget-total">
                      {staffMad(v.budgetCents, locale)}
                    </td>
                    <td className={`${td} text-end`}>{staffMad(v.actualCents, locale)}</td>
                    {draft && <td />}
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-caption">{fill(b.fund, { rate: staffNumber(bpsText(budget.worksFundBps), locale), amount: staffMad(annualWorksFund(v.budgetCents, budget.worksFundBps), locale) })}</p>
            {v.unlinkedCents > 0 && <p className="mt-1 text-caption text-ink-muted">{fill(b.unlinked, { amount: staffMad(v.unlinkedCents, locale) })}</p>}
          </section>
          {draft && (
            <div className="mb-6 grid gap-4 lg:grid-cols-2">
              <ActionForm action={addBudgetLineAction.bind(null, id, budget.id)} submit={b.addLine} className={`${box} grid gap-2 sm:grid-cols-2`} testId="syndic-add-line">
                <div>
                  <label htmlFor="category" className={labelClass}>
                    {b.category}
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
                  <label htmlFor="keyId" className={labelClass}>
                    {b.key}
                  </label>
                  <select id="keyId" name="keyId" className={fieldClass}>
                    {s.keys.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="label" className={labelClass}>
                    {b.label}
                  </label>
                  <input id="label" name="label" required maxLength={160} className={fieldClass} />
                </div>
                <div>
                  <label htmlFor="amount" className={labelClass}>
                    {b.amount}
                  </label>
                  <input id="amount" name="amount" inputMode="decimal" required className={fieldClass} />
                </div>
              </ActionForm>
              <div className={`${box} space-y-4`}>
                <ActionForm action={setWorksFundAction.bind(null, id, budget.id)} submit={b.saveRate} variant="outline" className="flex flex-wrap items-end gap-2">
                  <div>
                    <label htmlFor="rate" className={labelClass}>
                      {b.worksFund}
                    </label>
                    <input id="rate" name="rate" defaultValue={String(budget.worksFundBps / 100).replace(".", ",")} className={`${fieldClass} w-28`} />
                    <p className="mt-1 text-micro text-ink-muted">{t.legal}</p>
                  </div>
                </ActionForm>
                <ActionForm action={adoptBudgetAction.bind(null, id, budget.id)} submit={b.adopt} confirmText={b.confirmAdopt} testId="syndic-adopt" />
              </div>
            </div>
          )}
          {budget.status !== "DRAFT" && (
            <section className={`${box} mb-6`} aria-labelledby="calls">
              <h2 id="calls" className="mb-3 font-semibold">
                {b.calls}
              </h2>
              <ul className="flex flex-wrap gap-3" data-testid="syndic-periods">
                {Array.from({ length: copro.callsPerYear }, (_, i) => i + 1).map((i) => {
                  const label = periodLabel(year, copro.callsPerYear, i);
                  return (
                    <li key={i}>
                      {v.issuedPeriods.includes(i) ? (
                        <span className="inline-flex h-10 items-center rounded-full bg-surface-2 px-4 text-caption">{fill(b.issuedLabel, { period: label })}</span>
                      ) : budget.status === "ADOPTED" ? (
                        <ActionForm action={issueCallAction.bind(null, id, budget.id, i)} submit={fill(b.issue, { period: label })} variant="outline" testId={`syndic-issue-${i}`} />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {budget.status === "ADOPTED" && v.issuedPeriods.length === copro.callsPerYear && !v.regularised && <ActionForm action={closeYearAction.bind(null, id, budget.id)} submit={b.close} confirmText={b.confirmClose} className="mt-4" />}
            </section>
          )}
          <section aria-labelledby="cats">
            <h2 id="cats" className="mb-3 text-title-s font-semibold">
              {b.byCategory}
            </h2>
            <ul className={`${box} space-y-1`}>
              {v.categories.map((c) => (
                <li key={c.category} className="flex justify-between gap-2">
                  <span>{t.category[c.category]}</span>
                  <span>
                    {staffMad(c.actualCents, locale)} / {staffMad(c.budgetCents, locale)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </AdminPage>
  );
}
