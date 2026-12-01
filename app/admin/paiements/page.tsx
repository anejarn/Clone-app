import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { fill, staffDate, staffMad, staffMessages } from "@/lib/i18n/staff";
import type { PaymentPurpose, PaymentStatus } from "@/lib/generated/prisma/enums";
import { requireAdminPage } from "@/lib/server/authz";
import { paymentsAvailability } from "@/lib/server/payments/settings";
import { adminPayments, PAYMENT_PURPOSES, PAYMENT_STATUSES } from "@/lib/server/payments/views";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Paiements");

/** V2-1, Paiements (associés): every online payment with filters; links to the reconciliation and the parameters. */
export default function Page(props: PageProps<"/admin/paiements">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

const fieldClass = "h-11 rounded-sm border border-ink-faint bg-white px-3";

async function Content({ searchParams }: PageProps<"/admin/paiements">) {
  const { organizationId, user } = await requireAdminPage("/admin/paiements");
  const locale = user.locale ?? "fr";
  const t = staffMessages(locale).payments;
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const status = PAYMENT_STATUSES.includes(one("status") as PaymentStatus) ? (one("status") as PaymentStatus) : undefined;
  const purpose = PAYMENT_PURPOSES.includes(one("purpose") as PaymentPurpose) ? (one("purpose") as PaymentPurpose) : undefined;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(one("month")) ? one("month") : undefined;
  const [rows, av] = await Promise.all([adminPayments(organizationId, { status, purpose, month }), paymentsAvailability(organizationId)]);
  return (
    <AdminPage title={t.title} intro={t.intro} locale={locale}>
      <div className="mb-4 space-y-2" data-testid="payments-provider">
        <p className="font-medium">{fill(t.provider, { name: av.provider.name })}</p>
        {av.provider.name === "simulated" && <p className="rounded-sm border border-dashed border-ink-faint p-2 text-caption">{t.simulated}</p>}
        {!av.provider.configured && <p className="text-caption text-error">{fill(t.providerOff, { notice: av.provider.notice ?? "" })}</p>}
        {av.provider.configured && !av.settings.enabled && <p className="text-caption text-ink-muted">{t.disabledOrg}</p>}
      </div>
      <nav className="mb-6 flex flex-wrap gap-4">
        <Link href="/admin/paiements/rapprochement" className="font-semibold underline underline-offset-2">
          {t.reconLink}
        </Link>
        <Link href="/admin/paiements/parametres" className="font-semibold underline underline-offset-2">
          {t.settingsLink}
        </Link>
      </nav>
      <form method="get" className="mb-4 flex flex-wrap items-end gap-3" aria-label={t.filters.apply}>
        <label className="text-caption">
          <span className="mb-1 block font-medium">{t.filters.status}</span>
          <select name="status" defaultValue={status ?? ""} className={fieldClass}>
            <option value="">{t.filters.all}</option>
            {PAYMENT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t.status[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-caption">
          <span className="mb-1 block font-medium">{t.filters.purpose}</span>
          <select name="purpose" defaultValue={purpose ?? ""} className={fieldClass}>
            <option value="">{t.filters.all}</option>
            {PAYMENT_PURPOSES.map((s) => (
              <option key={s} value={s}>
                {t.purpose[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-caption">
          <span className="mb-1 block font-medium">{t.filters.month}</span>
          <input name="month" defaultValue={month ?? ""} pattern="\d{4}-\d{2}" className={`${fieldClass} w-32`} />
        </label>
        <button type="submit" className="h-11 rounded-sm border border-ink px-4 font-semibold">
          {t.filters.apply}
        </button>
      </form>
      <section className="rounded-lg border border-line bg-white p-4 md:p-6">
        {rows.length === 0 ? (
          <p className="text-ink-muted">{t.none}</p>
        ) : (
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t.title}>
            <table className="w-full min-w-[820px] text-body" data-testid="payments-table">
              <thead>
                <tr className="border-b border-line text-caption text-ink-muted">
                  <th className="py-2 pe-3 text-start font-medium">{t.columns.date}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t.columns.object}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t.columns.payer}</th>
                  <th className="py-2 pe-3 text-end font-medium">{t.columns.amount}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t.columns.status}</th>
                  <th className="py-2 pe-3 text-end font-medium">{t.columns.refunded}</th>
                  <th className="py-2 text-start font-medium">{t.columns.receipt}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id} className="border-b border-line last:border-0" data-testid="payment-row" data-status={p.status} data-purpose={p.purpose}>
                    <td className="py-2 pe-3 whitespace-nowrap">
                      <Link href={`/admin/paiements/${p.id}`} className="underline underline-offset-2">
                        {staffDate(p.createdAt, locale)}
                      </Link>
                    </td>
                    <td className="py-2 pe-3">
                      {t.purpose[p.purpose]}
                      {p.part ? ` (${t.part[p.part]})` : ""} · <bdi>{p.object}</bdi>
                      {p.anomaly && <span className="ms-2 rounded-pill bg-[#fdecea] px-2 text-micro font-semibold text-error">{t.detail.anomalyTitle}</span>}
                    </td>
                    <td className="py-2 pe-3">
                      <bdi>{p.payerName}</bdi>
                    </td>
                    <td className="py-2 pe-3 text-end whitespace-nowrap tabular-nums">{staffMad(p.amountCents, locale)}</td>
                    <td className="py-2 pe-3">{t.status[p.status]}</td>
                    <td className="py-2 pe-3 text-end whitespace-nowrap tabular-nums">{p.refundedCents ? staffMad(p.refundedCents, locale) : "—"}</td>
                    <td className="py-2 whitespace-nowrap">{p.receipt ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AdminPage>
  );
}
