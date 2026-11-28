import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { formatDateTime } from "@/lib/format";
import { INSPECTION_KIND_LABEL } from "@/lib/quality/labels";
import { requireAdminPage } from "@/lib/server/authz";
import { listInspections } from "@/lib/server/quality/inspections";
import { taskListings } from "@/lib/server/operations/tasks";
import { startInspectionAction } from "./actions";

export const metadata: Metadata = { title: "Inspections" };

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
  return (
    <AdminPage title="Inspections" intro="Pour chaque pièce : la photo de référence « comme il faut », puis la vôtre, conforme ou non.">
      <section className="max-w-xl rounded-lg border border-line bg-white p-4 md:p-6">
        <ActionForm action={startInspectionAction} submit="Commencer l'inspection" label="Nouvelle inspection">
          <div>
            <label htmlFor="i-home" className={labelClass}>
              Logement
            </label>
            <select id="i-home" name="listingId" required className={fieldClass} defaultValue="">
              <option value="" disabled>
                Choisir…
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
        {items.length === 0 && <li className="p-3 text-ink-muted">Aucune inspection.</li>}
        {items.map((i) => (
          <li key={i.id} className="p-3">
            <Link href={`/admin/inspections/${i.id}`} className="font-semibold underline underline-offset-2">
              {INSPECTION_KIND_LABEL[i.kind]} · {i.listingTitle}
            </Link>
            <span className="block text-caption text-ink-muted">
              {formatDateTime(new Date(i.startedAt))} · {i.inspectorName ?? "–"} · {i.status === "DONE" ? `terminée, ${i.score} % conforme` : "en cours"}
            </span>
          </li>
        ))}
      </ul>
    </AdminPage>
  );
}
