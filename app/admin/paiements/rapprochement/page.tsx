import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { fill, staffDate, staffDateTime, staffMad, staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { reconciliation } from "@/lib/server/payments/views";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Rapprochement des paiements");

/**
 * V2-1, automatic reconciliation (associés): each payment vs the journal (received, fee, refunded), each booking paid
 * online vs what is due, the provider's notifications rejected — the items to check first.
 */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { organizationId, user } = await requireAdminPage("/admin/paiements");
  const locale = user.locale ?? "fr";
  const t = staffMessages(locale).payments;
  const r = t.recon;
  const data = await reconciliation(organizationId);
  const mad = (c: number) => staffMad(c, locale);
  const th = "py-2 pe-3 text-start font-medium";
  return (
    <AdminPage title={r.title} intro={r.intro} locale={locale}>
      <Link href="/admin/paiements" className="mb-4 inline-block font-medium underline underline-offset-2">
        {t.detail.back}
      </Link>
      <section className="mb-6 grid gap-3 sm:grid-cols-4" data-testid="recon-totals">
        {[
          [r.received, data.totals.received],
          [r.refunded, data.totals.refunded],
          [r.fees, data.totals.fees],
          [r.net, data.totals.received + data.totals.refunded - data.totals.fees],
        ].map(([k, v]) => (
          <div key={k as string} className="rounded-lg border border-line bg-white p-4">
            <p className="text-caption text-ink-muted">{k}</p>
            <p className="text-title-s font-semibold tabular-nums">{mad(v as number)}</p>
          </div>
        ))}
      </section>
      <p className={data.unmatched ? "mb-6 font-semibold text-error" : "mb-6 font-semibold"} data-testid="recon-unmatched" data-count={data.unmatched}>
        {data.unmatched ? fill(r.unmatched, { n: data.unmatched }) : r.allMatched}
      </p>

      <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="pay">
        <h2 id="pay" className="text-title-s font-semibold">
          {r.payments}
        </h2>
        <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label={r.payments}>
          <table className="w-full min-w-[860px]" data-testid="recon-payments">
            <thead>
              <tr className="border-b border-line text-caption text-ink-muted">
                <th className={th}>{t.columns.date}</th>
                <th className={th}>{t.columns.object}</th>
                <th className={th}>{t.columns.status}</th>
                <th className={`${th} text-end`}>{t.columns.amount}</th>
                <th className={`${th} text-end`}>{r.journal}</th>
                <th className={th}>{r.issues}</th>
              </tr>
            </thead>
            <tbody>
              {data.lines.map((l) => (
                <tr key={l.payment.id} className="border-b border-line last:border-0" data-testid="recon-line" data-issues={l.issues.join(" ")}>
                  <td className="py-2 pe-3 whitespace-nowrap">
                    <Link href={`/admin/paiements/${l.payment.id}`} className="underline underline-offset-2">
                      {staffDate(l.payment.createdAt, locale)}
                    </Link>
                  </td>
                  <td className="py-2 pe-3">
                    {t.purpose[l.payment.purpose]} · <bdi>{l.payment.object}</bdi>
                  </td>
                  <td className="py-2 pe-3">{t.status[l.payment.status]}</td>
                  <td className="py-2 pe-3 text-end tabular-nums whitespace-nowrap">
                    {mad(l.payment.amountCents)}
                    {l.payment.refundedCents ? ` / −${mad(l.payment.refundedCents)}` : ""}
                  </td>
                  <td className="py-2 pe-3 text-end tabular-nums whitespace-nowrap">
                    {mad(l.journal.received)}
                    {l.journal.refunded ? ` / ${mad(l.journal.refunded)}` : ""}
                    {l.journal.fee ? ` (${r.fees} ${mad(l.journal.fee)})` : ""}
                  </td>
                  <td className="py-2">{l.issues.length ? l.issues.map((i) => r.issue[i]).join(", ") : <span className="text-ink-muted">{r.ok}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="bk">
        <h2 id="bk" className="text-title-s font-semibold">
          {r.bookings}
        </h2>
        {data.bookings.length === 0 ? (
          <p className="mt-2 text-ink-muted">{r.noBookings}</p>
        ) : (
          <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label={r.bookings}>
            <table className="w-full min-w-[760px]" data-testid="recon-bookings">
              <thead>
                <tr className="border-b border-line text-caption text-ink-muted">
                  <th className={th}>{r.bookingCols.home}</th>
                  <th className={th}>{r.bookingCols.arrival}</th>
                  <th className={`${th} text-end`}>{r.bookingCols.expected}</th>
                  <th className={`${th} text-end`}>{r.bookingCols.paid}</th>
                  <th className={`${th} text-end`}>{r.bookingCols.due}</th>
                  <th className={th}>{r.bookingCols.issue}</th>
                </tr>
              </thead>
              <tbody>
                {data.bookings.map((b) => (
                  <tr key={b.bookingId} className="border-b border-line last:border-0" data-testid="recon-booking" data-issue={b.issue ?? ""}>
                    <td className="py-2 pe-3">
                      <Link href={`/admin/reservations/${b.bookingId}`} className="underline underline-offset-2">
                        <bdi>{b.title}</bdi>
                      </Link>
                      {b.status === "CANCELLED" && ` (${r.cancelled})`}
                    </td>
                    <td className="py-2 pe-3 whitespace-nowrap">{staffDate(new Date(`${b.checkIn}T00:00:00Z`), locale)}</td>
                    <td className="py-2 pe-3 text-end tabular-nums">{mad(b.expectedCents)}</td>
                    <td className="py-2 pe-3 text-end tabular-nums">{mad(b.paidCents)}</td>
                    <td className="py-2 pe-3 text-end tabular-nums">{mad(b.dueCents)}</td>
                    <td className="py-2">{b.issue ? r.bookingIssue[b.issue] : <span className="text-ink-muted">{r.ok}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {data.rejected.length > 0 && (
        <section className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="rej">
          <h2 id="rej" className="text-title-s font-semibold">
            {r.rejected}
          </h2>
          <ul className="mt-2 space-y-1 text-caption" data-testid="recon-rejected">
            {data.rejected.map((e) => (
              <li key={e.id}>
                {staffDateTime(e.receivedAt, locale)} · {e.amountCents !== null ? mad(e.amountCents) : "—"} · {e.reason ?? "—"}
                {e.paymentId && (
                  <>
                    {" · "}
                    <Link href={`/admin/paiements/${e.paymentId}`} className="underline">
                      {t.title}
                    </Link>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </AdminPage>
  );
}
