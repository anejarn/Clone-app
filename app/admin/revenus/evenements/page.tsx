import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { formatMad } from "@/lib/format";
import { centimesToDirhams } from "@/lib/money";
import { isoNight } from "@/lib/pricing";
import { EVENT_CATEGORY_LABEL } from "@/lib/revenue";
import { bpsToSignedPercent } from "@/lib/revenue/form";
import { staffToday } from "@/lib/server/admin/bookings";
import { requireAdminPage } from "@/lib/server/authz";
import { listRevenueEvents } from "@/lib/server/revenue/settings";
import { addProvisionalEventsAction, createRevenueEventAction, deleteRevenueEventAction, updateRevenueEventAction } from "../actions";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Événements");

const fr = (d: Date) => isoNight(d).split("-").reverse().join("/");

type EventRow = Awaited<ReturnType<typeof listRevenueEvents>>[number];

/** The calendar of local events of the revenue management (Lot 12, associés): add, change, delete, provisional list. */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

function EventFields({ e }: { e?: EventRow }) {
  const value = e ? (e.adjustmentType === "FIXED" ? (e.amountCents! < 0 ? "-" : "") + centimesToDirhams(Math.abs(e.amountCents!)) : bpsToSignedPercent(e.percentBps!)) : "";
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <label className="block">
        <span className={labelClass}>Nom</span>
        <input name="name" required defaultValue={e?.name} className={fieldClass} />
      </label>
      <label className="block">
        <span className={labelClass}>Catégorie</span>
        <select name="category" defaultValue={e?.category ?? "FESTIVAL"} className={fieldClass}>
          {Object.entries(EVENT_CATEGORY_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className={labelClass}>Première nuit</span>
        <input name="startDate" type="date" required defaultValue={e ? isoNight(e.startDate) : undefined} className={fieldClass} />
      </label>
      <label className="block">
        <span className={labelClass}>Dernière nuit (incluse)</span>
        <input name="endDate" type="date" required defaultValue={e ? isoNight(e.endDate) : undefined} className={fieldClass} />
      </label>
      <label className="block">
        <span className={labelClass}>Type d&apos;ajustement</span>
        <select name="type" defaultValue={e?.adjustmentType ?? "PERCENT"} className={fieldClass}>
          <option value="PERCENT">Pourcentage</option>
          <option value="FIXED">Montant par nuit (MAD)</option>
        </select>
      </label>
      <label className="block">
        <span className={labelClass}>Ajustement (ex. 15, -10 ou 300)</span>
        <input name="value" required defaultValue={value} className={fieldClass} />
      </label>
      <label className="block sm:col-span-2">
        <span className={labelClass}>Notes</span>
        <input name="notes" defaultValue={e?.notes} className={fieldClass} />
      </label>
      <label className="flex items-center gap-2 self-end">
        <input type="checkbox" name="toVerify" defaultChecked={e?.toVerify ?? false} className="size-5" />
        Dates à vérifier
      </label>
    </div>
  );
}

async function Content() {
  const { organizationId } = await requireAdminPage("/admin/revenus");
  const today = staffToday();
  const events = await listRevenueEvents(organizationId, { from: isoNight(new Date(today.getTime() - 30 * 86_400_000)) });
  return (
    <AdminPage
      title="Calendrier des événements"
      intro="Vacances scolaires, fêtes religieuses, festivals et matchs : chaque événement ajuste les suggestions de prix de tous les logements sur ses nuits (un seul par nuit, celui qui compte le plus). Les dates marquées « à vérifier » sont approximatives."
    >
      <Link href="/admin/revenus" className="mb-4 inline-block font-medium underline underline-offset-2">
        Retour à Revenus
      </Link>
      <div className="mb-6">
        <ActionForm action={addProvisionalEventsAction} submit="Ajouter la liste provisoire 2027" variant="outline" className="space-y-2" testId="add-provisional" />
      </div>
      <section aria-labelledby="new-event" className="rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="new-event" className="text-title-s font-semibold">
          Nouvel événement
        </h2>
        <ActionForm action={createRevenueEventAction} submit="Ajouter l'événement" className="mt-3 space-y-3" testId="new-event-form">
          <EventFields />
        </ActionForm>
      </section>
      <section aria-labelledby="events" className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="events" className="text-title-s font-semibold">
          Événements ({events.length})
        </h2>
        {events.length === 0 ? (
          <p className="mt-2 text-ink-muted">Aucun événement.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line" data-testid="revenue-events">
            {events.map((e) => (
              <li key={e.id} className="py-3" data-testid="revenue-event">
                <details>
                  <summary className="cursor-pointer">
                    <span className="font-medium">{e.name}</span>
                    <span className="text-ink-muted">
                      {" "}
                      · {EVENT_CATEGORY_LABEL[e.category]} · du {fr(e.startDate)} au {fr(e.endDate)} ·{" "}
                      {e.adjustmentType === "FIXED" ? `${e.amountCents! >= 0 ? "+" : ""}${formatMad(e.amountCents!)} la nuit` : `${e.percentBps! >= 0 ? "+" : ""}${bpsToSignedPercent(e.percentBps!)} %`}
                    </span>
                    {e.toVerify && <span className="ms-2 rounded-pill bg-surface-3 px-2 py-0.5 text-micro font-semibold">à vérifier</span>}
                  </summary>
                  <div className="mt-3 space-y-3">
                    <ActionForm action={updateRevenueEventAction.bind(null, e.id)} submit="Enregistrer" className="space-y-3">
                      <EventFields e={e} />
                    </ActionForm>
                    <ActionForm action={deleteRevenueEventAction.bind(null, e.id)} submit="Supprimer" variant="link" className="space-y-2" confirmText="Supprimer cet événement ?" />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </AdminPage>
  );
}
