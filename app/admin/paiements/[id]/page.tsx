import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffDate, staffDateTime, staffMad, staffMessages } from "@/lib/i18n/staff";
import { centimesToDirhams } from "@/lib/money";
import { requireAdminPage } from "@/lib/server/authz";
import { adminPayment } from "@/lib/server/payments/views";
import { staffTitle } from "@/lib/server/staff-metadata";
import { ID_RE } from "@/lib/server/schemas";
import { refundAction } from "../actions";

export const generateMetadata = staffTitle("Paiement");

/** V2-1: one payment (associés): amounts, provider's notifications, refunds (with the policy's suggestion), journal. */
export default function Page(props: PageProps<"/admin/paiements/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/paiements/[id]">) {
  const { organizationId, user } = await requireAdminPage("/admin/paiements");
  const locale = user.locale ?? "fr";
  const all = staffMessages(locale);
  const t = all.payments;
  const d = t.detail;
  const { id } = await params;
  const p = ID_RE.test(id) ? await adminPayment(organizationId, id) : null;
  const back = (
    <Link href="/admin/paiements" className="mb-4 inline-block font-medium underline underline-offset-2">
      {d.back}
    </Link>
  );
  if (!p) {
    return (
      <AdminPage title={d.notFound} locale={locale}>
        {back}
      </AdminPage>
    );
  }
  const mad = (c: number) => staffMad(c, locale);
  const rows: [string, string][] = [
    [d.amount, mad(p.amountCents)],
    [d.fee, mad(p.feeCents)],
    [d.refunded, mad(p.refundedCents)],
    [d.method, p.methodLabel || "—"],
    [d.providerRef, p.providerRef ?? "—"],
    [d.paidAt, p.paidAt ? staffDateTime(p.paidAt, locale) : "—"],
    [d.receipt, p.receipt ?? "—"],
    [d.payer, `${p.payerName}${p.payerEmail ? ` <${p.payerEmail}>` : ""}`],
  ];
  const s = p.suggestion;
  return (
    <AdminPage title={`${t.purpose[p.purpose]}${p.part ? ` (${t.part[p.part]})` : ""} · ${t.status[p.status]}`} intro={p.object} locale={locale}>
      {back}
      <section className="rounded-lg border border-line bg-white p-4 md:p-6" data-testid="payment-detail" data-status={p.status}>
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[220px_1fr]">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-ink-muted">{k}</dt>
              <dd className="tabular-nums">
                <bdi>{v}</bdi>
              </dd>
            </div>
          ))}
        </dl>
        {p.anomaly && (
          <p role="status" className="mt-4 rounded-sm border border-error p-3 text-error" data-testid="payment-anomaly">
            {d.anomaly[p.anomaly as keyof typeof d.anomaly] ?? p.anomaly}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-4">
          {p.receipt && (
            <a href={`/api/admin/payments/${p.id}/receipt`} className="font-semibold underline" data-testid="admin-receipt">
              {d.download}
            </a>
          )}
          {p.bookingId && (
            <Link href={`/admin/reservations/${p.bookingId}`} className="font-semibold underline">
              {d.booking}
            </Link>
          )}
        </div>
      </section>

      {p.status === "SUCCEEDED" && (
        <section className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="refund">
          <h2 id="refund" className="text-title-s font-semibold">
            {d.refundTitle}
          </h2>
          <p className="mt-1" data-testid="refundable">
            {fill(d.refundable, { amount: mad(p.refundableCents) })}
          </p>
          {s && (
            <p className="mt-1 text-ink-muted" data-testid="refund-suggestion">
              {fill(s.cancelled ? d.suggestion : d.suggestionIfNow, { policy: t.policy[s.policy as keyof typeof t.policy] ?? s.policy, days: s.daysBefore, percent: String(s.refundBps / 100).replace(".", locale === "en" ? "." : ","), amount: mad(s.refundCents) })}
            </p>
          )}
          {p.refundableCents > 0 ? (
            <ActionForm action={refundAction.bind(null, p.id)} submit={d.refundSubmit} confirmText={d.refundConfirm} className="mt-3 max-w-md space-y-3" testId="refund-form">
              <div>
                <label htmlFor="amount" className={labelClass}>
                  {d.refundAmount}
                </label>
                <input id="amount" name="amount" inputMode="decimal" required defaultValue={centimesToDirhams(s && s.cancelled && s.refundCents > 0 ? s.refundCents : p.refundableCents)} className={fieldClass} />
              </div>
              <div>
                <label htmlFor="reason" className={labelClass}>
                  {d.refundReason}
                </label>
                <input id="reason" name="reason" required maxLength={500} className={fieldClass} />
              </div>
            </ActionForm>
          ) : (
            <p className="mt-2 text-ink-muted">{d.nothingToRefund}</p>
          )}
        </section>
      )}

      {p.refunds.length > 0 && (
        <section className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="refunds">
          <h2 id="refunds" className="text-title-s font-semibold">
            {d.refunds}
          </h2>
          <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label={d.refunds}>
            <table className="w-full min-w-[560px]" data-testid="refunds-table">
              <thead>
                <tr className="border-b border-line text-caption text-ink-muted">
                  <th className="py-2 pe-3 text-start font-medium">{d.refundCols.when}</th>
                  <th className="py-2 pe-3 text-end font-medium">{d.refundCols.amount}</th>
                  <th className="py-2 pe-3 text-start font-medium">{d.refundCols.status}</th>
                  <th className="py-2 text-start font-medium">{d.refundCols.reason}</th>
                </tr>
              </thead>
              <tbody>
                {p.refunds.map((r) => (
                  <tr key={r.id} className="border-b border-line last:border-0" data-testid="refund-row" data-status={r.status}>
                    <td className="py-2 pe-3 whitespace-nowrap">{staffDateTime(r.createdAt, locale)}</td>
                    <td className="py-2 pe-3 text-end tabular-nums">{mad(r.amountCents)}</td>
                    <td className="py-2 pe-3">{d.refundStatus[r.status]}</td>
                    <td className="py-2">
                      <bdi>{r.reason}</bdi>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="events">
        <h2 id="events" className="text-title-s font-semibold">
          {d.events}
        </h2>
        <ul className="mt-2 space-y-1 text-caption">
          {p.events.map((e) => (
            <li key={e.id}>
              {staffDateTime(e.receivedAt, locale)} · {e.status} · {e.amountCents !== null ? mad(e.amountCents) : "—"} · {d.outcome[e.outcome]}
              {e.reason ? ` (${e.reason})` : ""}
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="journal">
        <h2 id="journal" className="text-title-s font-semibold">
          {d.journal}
        </h2>
        <ul className="mt-2 space-y-1 text-caption" data-testid="payment-journal">
          {p.journal.map((j) => (
            <li key={j.seq}>
              {d.journalCols.seq} {j.seq} · {j.period} · {all.finances.account[j.account]} · {mad(j.amountCents)}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-caption text-ink-muted">{staffDate(p.createdAt, locale)}</p>
      </section>
    </AdminPage>
  );
}
