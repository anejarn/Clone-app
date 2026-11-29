import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffDateTime, staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { listInspections } from "@/lib/server/quality/inspections";
import { taskListings } from "@/lib/server/operations/tasks";
import { startInspectionAction } from "./actions";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Inspections");

/**
 * Inspections (Lot 11): start one for a home (each room's reference photo, then yours), and the list — associés see
 * every inspection, an agent theirs. The random spot-check is drawn from Qualité.
 */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const access = await requireAdminPage("/admin/inspections");
  const [items, homes] = await Promise.all([listInspections(access), taskListings(access.organizationId)]);
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale);
  const s = t.inspections;
  return (
    <AdminPage title={t.nav["/admin/inspections"]} intro={s.intro} locale={locale}>
      <section className="max-w-xl rounded-lg border border-line bg-white p-4 md:p-6">
        <ActionForm action={startInspectionAction} submit={s.start} label={s.newLabel}>
          <div>
            <label htmlFor="i-home" className={labelClass}>
              {s.home}
            </label>
            <select id="i-home" name="listingId" required className={fieldClass} defaultValue="">
              <option value="" disabled>
                {s.choose}
              </option>
              {homes.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.title}
                </option>
              ))}
            </select>
          </div>
        </ActionForm>
      </section>
      <ul className="mt-6 divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="inspections">
        {items.length === 0 && <li className="p-3 text-ink-muted">{s.empty}</li>}
        {items.map((i) => (
          <li key={i.id} className="p-3">
            <Link href={`/admin/inspections/${i.id}`} className="font-semibold underline underline-offset-2">
              {t.qualityLabels.inspectionKind[i.kind]} · {i.listingTitle}
            </Link>
            <span className="block text-caption text-ink-muted">
              {staffDateTime(new Date(i.startedAt), locale)} · {i.inspectorName ?? "–"} · {i.status === "DONE" ? fill(s.done, { score: String(i.score) }) : s.inProgress}
            </span>
          </li>
        ))}
      </ul>
    </AdminPage>
  );
}
