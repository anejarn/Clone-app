import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { box, tableClass, td, th } from "@/components/admin/syndic/SyndicTabs";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffDateTime, staffMad, staffMessages, staffNumber } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { staffOverview } from "@/lib/server/syndic/dashboard";
import { staffTitle } from "@/lib/server/staff-metadata";
import { bpsText } from "@/lib/syndic/votes";
import { createCoproAction } from "./actions";

export const generateMetadata = staffTitle("Syndic");

/**
 * Syndic (V2-5), associés only: every copropriété of the organization with its collection rate, what is overdue and by
 * how many copropriétaires, open tickets and the next assembly; the form to add a copropriété.
 */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const access = await requireAdminPage("/admin/syndic");
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale).syndic;
  const o = await staffOverview(access.organizationId);
  return (
    <AdminPage title={t.title} intro={t.intro} locale={locale}>
      <p className="mb-4 text-caption" data-testid="syndic-totals">
        {fill(t.list.totals, { overdue: staffMad(o.overdueCents, locale), due: staffMad(o.dueCalledCents, locale), tickets: o.openTickets })}
      </p>
      {o.rows.length === 0 ? (
        <p className={`${box} mb-6`}>{t.list.empty}</p>
      ) : (
        <div className="mb-6 overflow-x-auto rounded-lg border border-line bg-white">
          <table className={`${tableClass} min-w-[720px]`} data-testid="syndic-coproprietes">
            <thead>
              <tr className="border-b border-line">
                <th className={th}>{t.list.name}</th>
                <th className={th}>{t.list.lots}</th>
                <th className={th}>{t.list.collection}</th>
                <th className={th}>{t.list.overdue}</th>
                <th className={th}>{t.list.arrears}</th>
                <th className={th}>{t.list.tickets}</th>
                <th className={th}>{t.list.nextAg}</th>
              </tr>
            </thead>
            <tbody>
              {o.rows.map((r) => (
                <tr key={r.id} className="border-b border-line-soft">
                  <td className={td}>
                    <Link href={`/admin/syndic/${r.id}`} className="font-semibold underline">
                      {r.name}
                    </Link>
                    {r.city && <span className="block text-ink-muted">{r.city}</span>}
                  </td>
                  <td className={td}>{r._count.lots}</td>
                  <td className={td}>{staffNumber(bpsText(r.collectionRateBps), locale)}</td>
                  <td className={`${td} ${r.overdueCents > 0 ? "font-semibold text-error" : ""}`}>{staffMad(r.overdueCents, locale)}</td>
                  <td className={td}>{r.ownersInArrears}</td>
                  <td className={td}>{r.openTickets}</td>
                  <td className={td}>{r.nextAssembly ? `${r.nextAssembly.title} · ${staffDateTime(r.nextAssembly.scheduledAt, locale)}` : t.list.none}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <details className={box}>
        <summary className="cursor-pointer font-semibold">{t.create.title}</summary>
        <ActionForm action={createCoproAction} submit={t.create.submit} className="mt-4 grid gap-3 md:grid-cols-2" testId="syndic-create">
          <div>
            <label htmlFor="name" className={labelClass}>
              {t.create.name}
            </label>
            <input id="name" name="name" required minLength={2} maxLength={160} className={fieldClass} />
          </div>
          <div>
            <label htmlFor="city" className={labelClass}>
              {t.create.city}
            </label>
            <input id="city" name="city" maxLength={80} className={fieldClass} />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="address" className={labelClass}>
              {t.create.address}
            </label>
            <input id="address" name="address" maxLength={300} className={fieldClass} />
          </div>
          <div>
            <label htmlFor="generalTotal" className={labelClass}>
              {t.create.generalTotal}
            </label>
            <input id="generalTotal" name="generalTotal" inputMode="numeric" defaultValue="1000" required className={fieldClass} />
            <p className="mt-1 text-micro text-ink-muted">{t.create.generalTotalHelp}</p>
          </div>
        </ActionForm>
      </details>
    </AdminPage>
  );
}
