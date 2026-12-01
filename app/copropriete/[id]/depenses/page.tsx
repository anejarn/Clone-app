import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { card, CoownerFallback, CoownerFrame } from "@/components/coowner/CoownerFrame";
import { ownerAmount, ownerDate } from "@/lib/i18n/bidi";
import { fill } from "@/lib/i18n/coowner";
import { budgetView, budgetYears, listInvoices } from "@/lib/server/syndic/accounts";
import { isoOf, todayIso } from "@/lib/server/syndic/common";
import { coownerContext, frameOf } from "@/lib/server/syndic/context";

export const metadata: Metadata = { title: "Dépenses" };

/** Transparency (V2-5): the year's budget against actual expenses by category, and the supplier invoices (files). */
export default function Page(props: PageProps<"/copropriete/[id]/depenses">) {
  return (
    <Suspense fallback={<CoownerFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: PageProps<"/copropriete/[id]/depenses">) {
  const { id } = await params;
  const sp = await searchParams;
  const c = await coownerContext(`/copropriete/${id}/depenses`, id);
  const { t, locale } = c;
  const orgId = c.viewer.organizationId;
  const years = await budgetYears(orgId, id);
  const current = Number(todayIso().slice(0, 4));
  const asked = Number(sp.annee);
  const year = Number.isInteger(asked) && asked >= 2000 && asked <= 2200 ? asked : current;
  const [view, invoices] = await Promise.all([budgetView(orgId, id, year), listInvoices(orgId, id, year)]);
  const e = t.expenses;
  const allYears = [...new Set([current, ...years])].sort((a, b) => b - a);
  return (
    <CoownerFrame {...frameOf(c)} active="expenses" here={`/copropriete/${id}/depenses`} title={e.title} intro={e.intro}>
      <nav aria-label={e.year} className="mb-4 flex flex-wrap gap-2">
        {allYears.map((y) => (
          <Link key={y} href={`/copropriete/${id}/depenses?annee=${y}`} aria-current={y === year ? "page" : undefined} className={`rounded-full px-3 py-1 text-caption font-semibold ${y === year ? "bg-ink text-white" : "border border-line bg-white"}`}>
            {y}
          </Link>
        ))}
      </nav>
      <section className={`${card} mb-6`} aria-labelledby="budget">
        <h2 id="budget" className="mb-2 text-title-s font-semibold">
          {fill(t.dashboard.budget, { year })}
        </h2>
        {view.categories.length === 0 ? (
          <p>{fill(t.dashboard.noBudget, { year })}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-caption" data-testid="coowner-budget">
              <thead>
                <tr className="border-b border-line text-ink-muted">
                  <th className="p-2 text-start font-medium">{e.category}</th>
                  <th className="p-2 text-end font-medium">{e.budgeted}</th>
                  <th className="p-2 text-end font-medium">{e.spent}</th>
                </tr>
              </thead>
              <tbody>
                {view.categories.map((x) => (
                  <tr key={x.category} className="border-b border-line-soft">
                    <td className="p-2">{t.category[x.category]}</td>
                    <td className="p-2 text-end">{ownerAmount(x.budgetCents, locale)}</td>
                    <td className={`p-2 text-end ${x.actualCents > x.budgetCents ? "font-semibold text-error" : ""}`}>{ownerAmount(x.actualCents, locale)}</td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td className="p-2">{e.total}</td>
                  <td className="p-2 text-end">{ownerAmount(view.budgetCents, locale)}</td>
                  <td className="p-2 text-end">{ownerAmount(view.actualCents, locale)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section aria-labelledby="invoices">
        <h2 id="invoices" className="mb-3 text-title-s font-semibold">
          {e.invoices}
        </h2>
        {invoices.length === 0 ? (
          <p className={card}>{e.none}</p>
        ) : (
          <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="coowner-invoices">
            {invoices.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <span>
                  <strong>
                    <bdi>{i.supplier}</bdi>
                  </strong>{" "}
                  · {t.category[i.category]} · {ownerDate(isoOf(i.invoiceDate), locale)}
                  <span className="block text-caption text-ink-muted">{i.paidOn ? fill(e.paid, { date: ownerDate(isoOf(i.paidOn), locale) }) : e.unpaid}</span>
                </span>
                <span className="flex items-center gap-3">
                  <strong>{ownerAmount(i.amountCents, locale)}</strong>
                  {i.fileId && (
                    <a href={`/copropriete/${id}/fichiers/${i.fileId}`} className="underline" target="_blank" rel="noopener">
                      {e.file}
                    </a>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </CoownerFrame>
  );
}
