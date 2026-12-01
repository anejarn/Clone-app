import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { card, CoownerFallback, CoownerFrame } from "@/components/coowner/CoownerFrame";
import { ownerAmount, ownerDate } from "@/lib/i18n/bidi";
import { coownerDateTime, fill, percentText } from "@/lib/i18n/coowner";
import { coownerContext, frameOf } from "@/lib/server/syndic/context";
import { coownerDashboard } from "@/lib/server/syndic/dashboard";

export const metadata: Metadata = { title: "Tableau de bord" };

/**
 * A copropriétaire's dashboard (V2-5): their lots and balance, the copropriété's budget against actual expenses, the
 * impayés as totals (names only where the copropriété allows it), tickets and assemblies.
 */
export default function Page(props: PageProps<"/copropriete/[id]">) {
  return (
    <Suspense fallback={<CoownerFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/copropriete/[id]">) {
  const { id } = await params;
  const c = await coownerContext(`/copropriete/${id}`, id);
  const { t, locale } = c;
  const d = await coownerDashboard(c.viewer, id);
  const base = `/copropriete/${id}`;
  const balance = d.me.balanceCents;
  const open = (d.tickets.OPEN ?? 0) + (d.tickets.IN_PROGRESS ?? 0) + (d.tickets.WAITING ?? 0);
  return (
    <CoownerFrame {...frameOf(c)} active="dashboard" here={base} title={fill(t.dashboard.hello, { name: c.access.user.name.split(" ")[0] })} intro={fill(t.dashboard.intro, { copro: d.copro.name, org: c.organizationName })}>
      <div className="grid gap-4 md:grid-cols-2">
        <section className={card} aria-labelledby="balance" data-testid="coowner-balance">
          <h2 id="balance" className="text-caption text-ink-muted">
            {t.dashboard.balance}
          </h2>
          {balance > 0 ? (
            <>
              <p className="mt-1 text-title-l font-semibold" data-testid="coowner-balance-amount">
                {ownerAmount(balance, locale)}
              </p>
              <p className="text-caption">{t.dashboard.balanceOwed}</p>
            </>
          ) : balance < 0 ? (
            <>
              <p className="mt-1 text-title-l font-semibold" data-testid="coowner-balance-amount">
                {ownerAmount(-balance, locale)}
              </p>
              <p className="text-caption">{t.dashboard.balanceCredit}</p>
            </>
          ) : (
            <p className="mt-1 font-semibold" data-testid="coowner-balance-amount">
              {t.dashboard.balanceZero}
            </p>
          )}
          {d.me.overdueCents > 0 && <p className="mt-2 font-semibold text-error">{fill(t.dashboard.overdue, { amount: ownerAmount(d.me.overdueCents, locale) })}</p>}
          {d.me.nextDue && <p className="mt-2 text-caption">{fill(t.dashboard.nextDue, { amount: ownerAmount(d.me.nextDue.outstandingCents, locale), date: ownerDate(d.me.nextDue.dueDate, locale) })}</p>}
          <Link href={`${base}/compte`} className="mt-3 inline-block font-semibold underline">
            {t.dashboard.seeAccount}
          </Link>
        </section>

        <section className={card} aria-labelledby="lots">
          <h2 id="lots" className="text-caption text-ink-muted">
            {t.dashboard.myLots}
          </h2>
          {d.council && <p className="mt-1 text-caption font-semibold">{t.dashboard.council}</p>}
          <ul className="mt-2 space-y-1">
            {d.lots.map((l) => (
              <li key={l.number}>
                <strong>{fill(t.dashboard.lot, { number: l.number })}</strong> · {t.lotType[l.type]}
                {l.building && <> · {fill(t.dashboard.building, { name: l.building })}</>}
                {l.shareBps < 10_000 && <> · {fill(t.dashboard.share, { share: percentText(l.shareBps, locale) })}</>}
              </li>
            ))}
          </ul>
        </section>

        <section className={card} aria-labelledby="budget">
          <h2 id="budget" className="text-caption text-ink-muted">
            {fill(t.dashboard.budget, { year: d.budget.year })}
          </h2>
          {d.budget.status ? (
            <>
              <p className="mt-1">
                {t.dashboard.budgeted} : <strong>{ownerAmount(d.budget.budgetCents, locale)}</strong> · {t.dashboard.spent} : <strong>{ownerAmount(d.budget.actualCents, locale)}</strong>
              </p>
              <ul className="mt-2 space-y-1 text-caption">
                {d.budget.categories.map((x) => (
                  <li key={x.category} className="flex justify-between gap-2">
                    <span>{t.category[x.category]}</span>
                    <span>
                      {ownerAmount(x.actualCents, locale)} / {ownerAmount(x.budgetCents, locale)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mt-1">{fill(t.dashboard.noBudget, { year: d.budget.year })}</p>
          )}
          <Link href={`${base}/depenses`} className="mt-3 inline-block font-semibold underline">
            {t.dashboard.seeExpenses}
          </Link>
        </section>

        <section className={card} aria-labelledby="arrears" data-testid="coowner-arrears">
          <h2 id="arrears" className="text-caption text-ink-muted">
            {t.dashboard.arrears}
          </h2>
          <p className="mt-1">{fill(t.dashboard.collection, { rate: percentText(d.arrears.collectionRateBps, locale) })}</p>
          <p className="mt-1">{d.arrears.overdueCents > 0 ? fill(t.dashboard.arrearsTotal, { amount: ownerAmount(d.arrears.overdueCents, locale), n: d.arrears.ownersInArrears, total: d.arrears.ownersTotal }) : t.dashboard.arrearsNone}</p>
          {d.arrears.names ? (
            d.arrears.names.length > 0 && (
              <div className="mt-2" data-testid="coowner-arrears-names">
                <p className="text-caption font-semibold">{t.dashboard.arrearsNames}</p>
                <ul className="text-caption">
                  {d.arrears.names.map((n) => (
                    <li key={n.name + n.lots.join()}>
                      {n.name} ({n.lots.join(", ")}) : {ownerAmount(n.overdueCents, locale)}
                    </li>
                  ))}
                </ul>
              </div>
            )
          ) : (
            <p className="mt-2 text-caption text-ink-muted">{t.dashboard.arrearsPrivate}</p>
          )}
        </section>

        <section className={card} aria-labelledby="tickets">
          <h2 id="tickets" className="text-caption text-ink-muted">
            {t.dashboard.tickets}
          </h2>
          <p className="mt-1">
            {fill(t.dashboard.ticketsOpen, { n: open })} · {fill(t.dashboard.ticketsResolved, { n: d.tickets.RESOLVED ?? 0 })}
          </p>
          <Link href={`${base}/tickets`} className="mt-3 inline-block font-semibold underline">
            {t.dashboard.seeTickets}
          </Link>
        </section>

        <section className={card} aria-labelledby="ag">
          <h2 id="ag" className="text-caption text-ink-muted">
            {t.dashboard.assemblies}
          </h2>
          {d.assemblies.length === 0 ? (
            <p className="mt-1">{t.dashboard.noAssembly}</p>
          ) : (
            <ul className="mt-1 space-y-1">
              {d.assemblies.map((a) => (
                <li key={a.id}>
                  <Link href={`${base}/assemblees/${a.id}`} className="font-semibold underline">
                    {a.title}
                  </Link>{" "}
                  · {coownerDateTime(a.scheduledAt, locale)} · {t.assemblies.status[a.status]}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </CoownerFrame>
  );
}
