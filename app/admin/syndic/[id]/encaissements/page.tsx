import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { box, SyndicTabs, tableClass, td, th } from "@/components/admin/syndic/SyndicTabs";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffDate, staffMad, staffNumber } from "@/lib/i18n/staff";
import { db } from "@/lib/server/db";
import { coproAccounts, PAYMENT_METHODS } from "@/lib/server/syndic/accounts";
import { todayIso } from "@/lib/server/syndic/common";
import { requireAdminPage } from "@/lib/server/authz";
import { staffCopro } from "@/lib/server/syndic/staff-context";
import { staffTitle } from "@/lib/server/staff-metadata";
import { bpsText } from "@/lib/syndic/votes";
import { recordPaymentAction, sendRemindersAction } from "../../actions";

export const generateMetadata = staffTitle("Copropriété");

/**
 * Encaissements (V2-5): every copropriétaire's account (called, settled, balance, overdue, last reminder), the form to
 * record a payment (virement, chèque, espèces — no online payment), the reminders due and the latest ones (letters).
 */
export default function Page(props: PageProps<"/admin/syndic/[id]/encaissements">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/syndic/[id]/encaissements">) {
  const { id } = await params;
  const { access, locale, t, copro } = await staffCopro(await requireAdminPage("/admin/syndic"), id);
  const [acc, reminders] = await Promise.all([
    coproAccounts(access.organizationId, id),
    db.coproReminder.findMany({ where: { coproprieteId: id, organizationId: access.organizationId }, orderBy: { sentAt: "desc" }, take: 15, select: { id: true, level: true, amountDueCents: true, sentAt: true, delivered: true, owner: { select: { name: true } } } }),
  ]);
  const p = t.payments;
  return (
    <AdminPage title={copro.name} locale={locale}>
      <SyndicTabs coproId={id} active="payments" t={t} />
      <p className="mb-4 text-caption">
        {t.overview.collection} : <strong>{staffNumber(bpsText(acc.collectionRateBps), locale)}</strong> · {t.overview.overdue} : <strong>{staffMad(acc.overdueCents, locale)}</strong> · {t.overview.arrears} : <strong>{acc.ownersInArrears}</strong>
      </p>
      <h2 className="mb-3 text-title-s font-semibold">{p.owners}</h2>
      <div className="mb-6 overflow-x-auto rounded-lg border border-line bg-white">
        <table className={`${tableClass} min-w-[760px]`} data-testid="syndic-accounts">
          <thead>
            <tr className="border-b border-line">
              <th className={th}>{p.name}</th>
              <th className={th}>{p.lots}</th>
              <th className={`${th} text-end`}>{p.called}</th>
              <th className={`${th} text-end`}>{p.paid}</th>
              <th className={`${th} text-end`}>{p.balance}</th>
              <th className={`${th} text-end`}>{p.overdue}</th>
              <th className={th}>{p.reminders}</th>
            </tr>
          </thead>
          <tbody>
            {acc.owners.map((o) => (
              <tr key={o.ownerId} className="border-b border-line-soft" data-testid="syndic-account-row" data-name={o.name}>
                <td className={td}>
                  <Link href={`/admin/syndic/${id}/encaissements/${o.ownerId}`} className="font-semibold underline">
                    {o.name}
                  </Link>
                </td>
                <td className={td}>{o.lots.join(", ")}</td>
                <td className={`${td} text-end`}>{staffMad(o.account.calledCents, locale)}</td>
                <td className={`${td} text-end`}>{staffMad(o.account.creditedCents, locale)}</td>
                <td className={`${td} text-end font-semibold`} data-testid="syndic-account-balance">
                  {staffMad(o.account.balanceCents, locale)}
                </td>
                <td className={`${td} text-end ${o.account.overdueCents > 0 ? "font-semibold text-error" : ""}`}>{staffMad(o.account.overdueCents, locale)}</td>
                <td className={td}>{o.lastReminder ? fill(p.lastReminder, { level: o.lastReminder.level, date: staffDate(o.lastReminder.sentAt, locale) }) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <ActionForm action={recordPaymentAction.bind(null, id)} submit={p.save} className={`${box} grid gap-2 sm:grid-cols-2`} testId="syndic-record-payment">
          <h2 className="font-semibold sm:col-span-2">{p.record}</h2>
          <div className="sm:col-span-2">
            <label htmlFor="ownerId" className={labelClass}>
              {p.owner}
            </label>
            <select id="ownerId" name="ownerId" className={fieldClass}>
              {acc.owners.map((o) => (
                <option key={o.ownerId} value={o.ownerId}>
                  {o.name} ({o.lots.join(", ")})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="amount" className={labelClass}>
              {p.amount}
            </label>
            <input id="amount" name="amount" inputMode="decimal" required className={fieldClass} />
          </div>
          <div>
            <label htmlFor="method" className={labelClass}>
              {p.method}
            </label>
            <select id="method" name="method" className={fieldClass}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {t.method[m]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="receivedOn" className={labelClass}>
              {p.receivedOn}
            </label>
            <input id="receivedOn" name="receivedOn" type="date" defaultValue={todayIso()} max={todayIso()} className={fieldClass} />
          </div>
          <div>
            <label htmlFor="reference" className={labelClass}>
              {p.reference}
            </label>
            <input id="reference" name="reference" maxLength={80} className={fieldClass} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="note" className={labelClass}>
              {p.note}
            </label>
            <input id="note" name="note" maxLength={500} className={fieldClass} />
          </div>
        </ActionForm>
        <section className={box} aria-labelledby="reminders">
          <h2 id="reminders" className="mb-2 font-semibold">
            {p.reminders}
          </h2>
          <p className="mb-1 text-caption">{fill(p.delays, { delays: copro.reminderDelaysDays.join(", ") })}</p>
          <p className="mb-3 text-micro text-ink-muted">{t.legal}</p>
          <ActionForm action={sendRemindersAction.bind(null, id)} submit={p.sendReminders} confirmText={p.confirmReminders} variant="outline" />
          <h3 className="mb-1 mt-4 text-caption font-semibold">{p.recent}</h3>
          {reminders.length === 0 ? (
            <p className="text-caption text-ink-muted">{p.noReminders}</p>
          ) : (
            <ul className="space-y-1 text-caption" data-testid="syndic-reminders">
              {reminders.map((r) => (
                <li key={r.id}>
                  {fill(p.reminderLine, { name: r.owner.name, level: r.level, amount: staffMad(r.amountDueCents, locale), date: staffDate(r.sentAt, locale) })} · {r.delivered ? p.delivered : p.notDelivered} ·{" "}
                  <a href={`/admin/syndic/${id}/relances/${r.id}`} className="underline" target="_blank" rel="noopener">
                    {p.letter}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AdminPage>
  );
}
