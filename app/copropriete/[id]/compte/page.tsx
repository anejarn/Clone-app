import type { Metadata } from "next";
import { Suspense } from "react";
import { card, CoownerFallback, CoownerFrame } from "@/components/coowner/CoownerFrame";
import { ltr, ownerAmount, ownerDate } from "@/lib/i18n/bidi";
import { fill } from "@/lib/i18n/coowner";
import { ownerStatement } from "@/lib/server/syndic/accounts";
import { isoOf } from "@/lib/server/syndic/common";
import { coownerContext, frameOf } from "@/lib/server/syndic/context";

export const metadata: Metadata = { title: "Mon compte" };

/** A copropriétaire's account (V2-5): calls of their lots with what was settled, payments, reminders. */
export default function Page(props: PageProps<"/copropriete/[id]/compte">) {
  return (
    <Suspense fallback={<CoownerFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/copropriete/[id]/compte">) {
  const { id } = await params;
  const c = await coownerContext(`/copropriete/${id}/compte`, id);
  const { t, locale } = c;
  const s = await ownerStatement(c.viewer.organizationId, id, c.current!.ownerId);
  const a = t.account;
  return (
    <CoownerFrame {...frameOf(c)} active="account" here={`/copropriete/${id}/compte`} title={a.title} intro={a.intro}>
      <dl className={`${card} mb-6 grid gap-3 sm:grid-cols-3`}>
        <div>
          <dt className="text-caption text-ink-muted">{a.called}</dt>
          <dd className="font-semibold">{ownerAmount(s.account.calledCents, locale)}</dd>
        </div>
        <div>
          <dt className="text-caption text-ink-muted">{a.paid}</dt>
          <dd className="font-semibold">{ownerAmount(s.account.creditedCents, locale)}</dd>
        </div>
        <div>
          <dt className="text-caption text-ink-muted">{a.balance}</dt>
          <dd className="font-semibold" data-testid="coowner-account-balance">
            {ownerAmount(s.account.balanceCents, locale)}
          </dd>
        </div>
      </dl>
      <p className="mb-6 text-caption text-ink-muted">{a.howToPay}</p>
      <section aria-labelledby="calls" className="mb-6">
        <h2 id="calls" className="mb-3 text-title-s font-semibold">
          {a.calls}
        </h2>
        {s.lines.length === 0 ? (
          <p className={card}>{a.none}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-line bg-white">
            <table className="w-full min-w-[560px] text-start text-caption" data-testid="coowner-calls">
              <thead>
                <tr className="border-b border-line text-ink-muted">
                  <th className="p-2 text-start font-medium">{a.colCall}</th>
                  <th className="p-2 text-start font-medium">{a.colLot}</th>
                  <th className="p-2 text-start font-medium">{a.colDue}</th>
                  <th className="p-2 text-end font-medium">{a.colAmount}</th>
                  <th className="p-2 text-end font-medium">{a.colPaid}</th>
                  <th className="p-2 text-end font-medium">{a.colLeft}</th>
                </tr>
              </thead>
              <tbody>
                {s.lines.map((l) => (
                  <tr key={l.id} className="border-b border-line-soft" data-testid="coowner-call-row" data-state={l.state}>
                    <td className="p-2">
                      <bdi>{l.callLabel}</bdi>
                      <span className="block text-ink-muted">
                        {a.state[l.state]}
                        {l.overdue && <strong className="ms-1 text-error">· {a.late}</strong>}
                      </span>
                    </td>
                    <td className="p-2">{ltr(l.lotNumber, locale)}</td>
                    <td className="p-2">{ownerDate(l.dueDate, locale)}</td>
                    <td className="p-2 text-end">{ownerAmount(l.amountCents, locale)}</td>
                    <td className="p-2 text-end">{ownerAmount(l.paidCents, locale)}</td>
                    <td className="p-2 text-end font-semibold">{ownerAmount(l.outstandingCents, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section aria-labelledby="payments" className="mb-6">
        <h2 id="payments" className="mb-3 text-title-s font-semibold">
          {a.payments}
        </h2>
        {s.payments.length === 0 ? (
          <p className={card}>{a.noPayments}</p>
        ) : (
          <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="coowner-payments">
            {s.payments.map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-2 p-3">
                <span>
                  {ownerDate(p.receivedOn, locale)} · {a.method[p.method]}
                  {p.cancelledAt && <strong className="ms-2 text-error">{a.cancelled}</strong>}
                </span>
                <span className={p.cancelledAt ? "line-through" : "font-semibold"}>{ownerAmount(p.amountCents, locale)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {s.reminders.length > 0 && (
        <section aria-labelledby="reminders">
          <h2 id="reminders" className="mb-3 text-title-s font-semibold">
            {a.reminders}
          </h2>
          <ul className={`${card} space-y-1`}>
            {s.reminders.map((r) => (
              <li key={r.id}>{fill(a.reminder, { level: r.level, date: ownerDate(isoOf(r.sentAt), locale), amount: ownerAmount(r.amountDueCents, locale) })}</li>
            ))}
          </ul>
        </section>
      )}
    </CoownerFrame>
  );
}
