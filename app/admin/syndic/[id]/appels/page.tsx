import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { box, SyndicTabs, tableClass, td, th } from "@/components/admin/syndic/SyndicTabs";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { staffDate, staffMad } from "@/lib/i18n/staff";
import { listCalls } from "@/lib/server/syndic/accounts";
import { todayIso } from "@/lib/server/syndic/common";
import { coproStructure } from "@/lib/server/syndic/setup";
import { requireAdminPage } from "@/lib/server/authz";
import { staffCopro } from "@/lib/server/syndic/staff-context";
import { staffTitle } from "@/lib/server/staff-metadata";
import { exceptionalCallAction } from "../../actions";

export const generateMetadata = staffTitle("Copropriété");

/** The calls issued (V2-5): provisional, exceptional, regularisation; the form for an exceptional call by one key. */
export default function Page(props: PageProps<"/admin/syndic/[id]/appels">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/syndic/[id]/appels">) {
  const { id } = await params;
  const { access, locale, t, copro } = await staffCopro(await requireAdminPage("/admin/syndic"), id);
  const [calls, s] = await Promise.all([listCalls(access.organizationId, id), coproStructure(access.organizationId, id)]);
  const c = t.calls;
  return (
    <AdminPage title={copro.name} locale={locale}>
      <SyndicTabs coproId={id} active="calls" t={t} />
      <h2 className="mb-3 text-title-s font-semibold">{c.title}</h2>
      {calls.length === 0 ? (
        <p className={`${box} mb-6`}>{c.none}</p>
      ) : (
        <div className="mb-6 overflow-x-auto rounded-lg border border-line bg-white">
          <table className={`${tableClass} min-w-[640px]`} data-testid="syndic-calls">
            <thead>
              <tr className="border-b border-line">
                <th className={th}>{c.label}</th>
                <th className={th}>{c.kind}</th>
                <th className={th}>{c.issue}</th>
                <th className={th}>{c.due}</th>
                <th className={`${th} text-end`}>{c.total}</th>
                <th className={`${th} text-end`}>{c.items}</th>
              </tr>
            </thead>
            <tbody>
              {calls.map((x) => (
                <tr key={x.id} className="border-b border-line-soft">
                  <td className={td}>
                    <Link href={`/admin/syndic/${id}/appels/${x.id}`} className="font-semibold underline">
                      {x.label}
                    </Link>
                  </td>
                  <td className={td}>{t.callKind[x.kind]}</td>
                  <td className={td}>{staffDate(x.issueDate, locale)}</td>
                  <td className={td}>{staffDate(x.dueDate, locale)}</td>
                  <td className={`${td} text-end`}>{staffMad(x.totalCents, locale)}</td>
                  <td className={`${td} text-end`}>{x._count.items}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <details className={box}>
        <summary className="cursor-pointer font-semibold">{c.exceptional}</summary>
        <ActionForm action={exceptionalCallAction.bind(null, id)} submit={c.submit} className="mt-3 grid gap-2 sm:grid-cols-2">
          <div>
            <label htmlFor="label" className={labelClass}>
              {c.exceptionalLabel}
            </label>
            <input id="label" name="label" required maxLength={160} className={fieldClass} />
          </div>
          <div>
            <label htmlFor="keyId" className={labelClass}>
              {c.key}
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
            <label htmlFor="amount" className={labelClass}>
              {c.amount}
            </label>
            <input id="amount" name="amount" inputMode="decimal" required className={fieldClass} />
          </div>
          <div>
            <label htmlFor="issueDate" className={labelClass}>
              {c.issueDate}
            </label>
            <input id="issueDate" name="issueDate" type="date" defaultValue={todayIso()} className={fieldClass} />
          </div>
        </ActionForm>
      </details>
    </AdminPage>
  );
}
