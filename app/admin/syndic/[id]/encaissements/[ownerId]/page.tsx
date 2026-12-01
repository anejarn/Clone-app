import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { box, SyndicTabs, tableClass, td, th } from "@/components/admin/syndic/SyndicTabs";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffDate, staffMad } from "@/lib/i18n/staff";
import { AppError } from "@/lib/server/errors";
import { ownerStatement } from "@/lib/server/syndic/accounts";
import { dayOf } from "@/lib/server/syndic/common";
import { requireAdminPage } from "@/lib/server/authz";
import { staffCopro } from "@/lib/server/syndic/staff-context";
import { staffTitle } from "@/lib/server/staff-metadata";
import { cancelPaymentAction } from "../../../actions";

export const generateMetadata = staffTitle("Compte copropriétaire");

/** One copropriétaire's account (V2-5): calls with what was settled, payments (cancel with a reason), reminders. */
export default function Page(props: PageProps<"/admin/syndic/[id]/encaissements/[ownerId]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/syndic/[id]/encaissements/[ownerId]">) {
  const { id, ownerId } = await params;
  const { access, locale, t, copro } = await staffCopro(await requireAdminPage("/admin/syndic"), id);
  const s = await ownerStatement(access.organizationId, id, ownerId).catch((e: unknown) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  const p = t.payments;
  return (
    <AdminPage title={s.owner.name} intro={copro.name} locale={locale}>
      <SyndicTabs coproId={id} active="payments" t={t} />
      <Link href={`/admin/syndic/${id}/encaissements`} className="mb-3 inline-block underline">
        {p.backToList}
      </Link>
      <p className="mb-4 font-semibold" data-testid="syndic-owner-balance">
        {p.balance} : {staffMad(s.account.balanceCents, locale)}
      </p>
      <h2 className="mb-2 text-title-s font-semibold">{p.calls}</h2>
      <div className="mb-6 overflow-x-auto rounded-lg border border-line bg-white">
        <table className={`${tableClass} min-w-[640px]`}>
          <thead>
            <tr className="border-b border-line">
              <th className={th}>{t.calls.label}</th>
              <th className={th}>{t.calls.lot}</th>
              <th className={th}>{t.calls.due}</th>
              <th className={`${th} text-end`}>{t.calls.total}</th>
              <th className={`${th} text-end`}>{t.calls.paid}</th>
              <th className={`${th} text-end`}>{t.calls.left}</th>
            </tr>
          </thead>
          <tbody>
            {s.lines.map((l) => (
              <tr key={l.id} className="border-b border-line-soft">
                <td className={td}>
                  {l.callLabel}
                  <span className="block text-ink-muted">{t.state[l.state]}</span>
                </td>
                <td className={td}>{l.lotNumber}</td>
                <td className={td}>{staffDate(dayOf(l.dueDate), locale)}</td>
                <td className={`${td} text-end`}>{staffMad(l.amountCents, locale)}</td>
                <td className={`${td} text-end`}>{staffMad(l.paidCents, locale)}</td>
                <td className={`${td} text-end ${l.overdue ? "font-semibold text-error" : ""}`}>{staffMad(l.outstandingCents, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2 className="mb-2 text-title-s font-semibold">{p.payments}</h2>
      {s.payments.length === 0 ? (
        <p className={`${box} mb-6`}>{p.noPayments}</p>
      ) : (
        <ul className="mb-6 space-y-2">
          {s.payments.map((x) => (
            <li key={x.id} className={box}>
              <p>
                <strong>{staffMad(x.amountCents, locale)}</strong> · {t.method[x.method]} · {staffDate(dayOf(x.receivedOn), locale)}
                {x.reference && <> · {x.reference}</>}
              </p>
              {x.cancelledAt ? (
                <p className="text-error">{fill(p.cancelledLabel, { reason: x.cancelReason ?? "" })}</p>
              ) : (
                <details className="mt-1">
                  <summary className="cursor-pointer text-caption underline">{p.cancel}</summary>
                  <ActionForm action={cancelPaymentAction.bind(null, id, x.id)} submit={p.cancel} variant="outline" className="mt-2 flex flex-wrap items-end gap-2">
                    <div>
                      <label htmlFor={`r-${x.id}`} className={labelClass}>
                        {p.cancelReason}
                      </label>
                      <input id={`r-${x.id}`} name="reason" required maxLength={500} className={fieldClass} />
                    </div>
                  </ActionForm>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      <h2 className="mb-2 text-title-s font-semibold">{p.reminders}</h2>
      {s.reminders.length === 0 ? (
        <p className={box}>{p.noReminders}</p>
      ) : (
        <ul className={`${box} space-y-1 text-caption`}>
          {s.reminders.map((r) => (
            <li key={r.id}>
              {fill(p.reminderLine, { name: s.owner.name, level: r.level, amount: staffMad(r.amountDueCents, locale), date: staffDate(r.sentAt, locale) })} ·{" "}
              <a href={`/admin/syndic/${id}/relances/${r.id}`} className="underline" target="_blank" rel="noopener">
                {p.letter}
              </a>
            </li>
          ))}
        </ul>
      )}
    </AdminPage>
  );
}
