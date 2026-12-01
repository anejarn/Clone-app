import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { box, SyndicTabs } from "@/components/admin/syndic/SyndicTabs";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { staffDateTime } from "@/lib/i18n/staff";
import { listAssemblies } from "@/lib/server/syndic/assemblies";
import { requireAdminPage } from "@/lib/server/authz";
import { staffCopro } from "@/lib/server/syndic/staff-context";
import { staffTitle } from "@/lib/server/staff-metadata";
import { createAssemblyAction } from "../../actions";

export const generateMetadata = staffTitle("Copropriété");

/** The copropriété's assemblées générales (V2-5) and the form to prepare one. */
export default function Page(props: PageProps<"/admin/syndic/[id]/assemblees">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/syndic/[id]/assemblees">) {
  const { id } = await params;
  const { access, locale, t, copro } = await staffCopro(await requireAdminPage("/admin/syndic"), id);
  const list = await listAssemblies(access.organizationId, id);
  const g = t.ag;
  return (
    <AdminPage title={copro.name} locale={locale}>
      <SyndicTabs coproId={id} active="assemblies" t={t} />
      {list.length === 0 ? (
        <p className={`${box} mb-6`}>{g.none}</p>
      ) : (
        <ul className="mb-6 divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="syndic-assemblies">
          {list.map((a) => (
            <li key={a.id}>
              <Link href={`/admin/syndic/${id}/assemblees/${a.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3 hover:bg-surface-2">
                <span>
                  <span className="block font-semibold">{a.title}</span>
                  <span className="block text-caption text-ink-muted">
                    {t.assemblyKind[a.kind]} · {staffDateTime(a.scheduledAt, locale)} · {a._count.resolutions}
                  </span>
                </span>
                <span className="text-caption font-semibold">{t.assemblyStatus[a.status]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <details className={box}>
        <summary className="cursor-pointer font-semibold">{g.create}</summary>
        <ActionForm action={createAssemblyAction.bind(null, id)} submit={g.create} className="mt-3 grid gap-2 sm:grid-cols-2" testId="syndic-create-assembly">
          <div className="sm:col-span-2">
            <label htmlFor="title" className={labelClass}>
              {g.titleField}
            </label>
            <input id="title" name="title" required minLength={3} maxLength={160} className={fieldClass} />
          </div>
          <div>
            <label htmlFor="kind" className={labelClass}>
              {g.kind}
            </label>
            <select id="kind" name="kind" className={fieldClass}>
              <option value="ORDINARY">{t.assemblyKind.ORDINARY}</option>
              <option value="EXTRAORDINARY">{t.assemblyKind.EXTRAORDINARY}</option>
            </select>
          </div>
          <div>
            <label htmlFor="scheduledAt" className={labelClass}>
              {g.scheduledAt}
            </label>
            <input id="scheduledAt" name="scheduledAt" type="datetime-local" required className={fieldClass} />
          </div>
          <div>
            <label htmlFor="place" className={labelClass}>
              {g.place}
            </label>
            <input id="place" name="place" maxLength={300} className={fieldClass} />
          </div>
          <div>
            <label htmlFor="visio" className={labelClass}>
              {g.visio}
            </label>
            <input id="visio" name="visio" type="url" maxLength={500} className={fieldClass} />
          </div>
        </ActionForm>
      </details>
    </AdminPage>
  );
}
