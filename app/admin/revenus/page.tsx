import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { formatMad } from "@/lib/format";
import { bpsToPercent } from "@/lib/money";
import { bpsToSignedPercent } from "@/lib/revenue/form";
import { requireAdminPage } from "@/lib/server/authz";
import { revenueParams } from "@/lib/server/revenue/plan";
import { revenueHomes } from "@/lib/server/revenue/views";
import { refreshSuggestionsAction, runAutoNowAction, saveRevenueParamsAction } from "./actions";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Revenus");

/**
 * Gestion des revenus (Lot 12, associés): every home with its base, floor and ceiling prices, its mode and its
 * suggestions to validate; recompute or apply the automatic mode now; the organization's parameters. A home's page:
 * /admin/revenus/<id>; the calendar of events: /admin/revenus/evenements.
 */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

const PERCENT_FIELDS: { name: string; label: string }[] = [
  { name: "highOccupancyBps", label: "Remplissage élevé à partir de (%)" },
  { name: "highOccupancyAdjBps", label: "Ajustement si remplissage élevé (%)" },
  { name: "lowOccupancyBps", label: "Remplissage faible jusqu'à (%)" },
  { name: "lowOccupancyAdjBps", label: "Ajustement si remplissage faible (%)" },
  { name: "lastMinuteAdjBps", label: "Ajustement dernière minute (%)" },
  { name: "farFutureAdjBps", label: "Ajustement réservation lointaine (%)" },
  { name: "gapAdjBps", label: "Ajustement nuits isolées (%)" },
];
const DAY_FIELDS: { name: string; label: string }[] = [
  { name: "horizonDays", label: "Nuits suggérées (jours à partir d'aujourd'hui)" },
  { name: "occupancyWindowDays", label: "Fenêtre du remplissage (nuits autour)" },
  { name: "occupancyHorizonDays", label: "Remplissage pris en compte jusqu'à (jours)" },
  { name: "lastMinuteDays", label: "Dernière minute : moins de (jours)" },
  { name: "farFutureDays", label: "Réservation lointaine : à partir de (jours)" },
  { name: "gapMaxNights", label: "Nuits isolées : au plus (nuits)" },
];

async function Content() {
  const { organizationId } = await requireAdminPage("/admin/revenus");
  const [homes, params] = await Promise.all([revenueHomes(organizationId), revenueParams(organizationId)]);
  const pending = homes.reduce((s, h) => s + h.pending, 0);
  return (
    <AdminPage
      title="Gestion des revenus"
      intro="Prix plancher convenu avec le propriétaire, prix plafond, événements locaux, remplissage, délai avant l'arrivée et nuits isolées : Sigma propose un prix par nuit, à valider, puis peut l'appliquer chaque jour en mode automatique. Les prix modifiés s'ajoutent aux « prix à reporter » sur les plateformes."
    >
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start">
        <ActionForm action={refreshSuggestionsAction.bind(null, "")} submit="Recalculer les suggestions" className="space-y-2" testId="refresh-all" />
        <ActionForm action={runAutoNowAction} submit="Appliquer le mode automatique maintenant" variant="outline" className="space-y-2" testId="auto-now" />
        <Link href="/admin/revenus/evenements" className="inline-flex h-9 items-center justify-center rounded-sm border border-ink px-4 font-semibold hover:bg-surface-2">
          Calendrier des événements
        </Link>
      </div>

      <section aria-labelledby="homes" className="rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="homes" className="text-title-s font-semibold">
          Logements
        </h2>
        <p className="mt-1 text-ink-muted" data-testid="pending-total">
          {pending} suggestion{pending > 1 ? "s" : ""} à valider
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-body" data-testid="revenue-homes">
            <thead>
              <tr className="border-b border-line text-left text-caption text-ink-muted">
                <th className="py-2 pe-3 font-medium">Logement</th>
                <th className="py-2 pe-3 font-medium">Prix de base</th>
                <th className="py-2 pe-3 font-medium">Plancher – plafond</th>
                <th className="py-2 pe-3 font-medium">Mode</th>
                <th className="py-2 font-medium">À valider</th>
              </tr>
            </thead>
            <tbody>
              {homes.map((h) => (
                <tr key={h.id} className="border-b border-line last:border-0" data-testid="revenue-home" data-listing={h.id}>
                  <td className="py-2 pe-3">
                    <Link href={`/admin/revenus/${h.id}`} className="font-medium underline underline-offset-2">
                      {h.title}
                    </Link>
                  </td>
                  <td className="py-2 pe-3">{formatMad(h.priceCents)}</td>
                  <td className="py-2 pe-3">{h.managed ? `${formatMad(h.managed.floorCents)} – ${formatMad(h.managed.ceilingCents)}` : <span className="text-ink-muted">À configurer</span>}</td>
                  <td className="py-2 pe-3">{h.managed ? (h.managed.mode === "AUTO" ? `Automatique (±${bpsToPercent(h.managed.maxDailyChangeBps)} %/jour)` : "Suggestions à valider") : "—"}</td>
                  <td className="py-2">{h.managed ? h.pending : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="params" className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="params" className="text-title-s font-semibold">
          Paramètres de l&apos;agence
        </h2>
        <p className="mt-1 text-caption text-ink-muted">
          Ordre de calcul : événement (un seul par nuit, le plus fort), remplissage, délai avant l&apos;arrivée, nuits isolées. Les pourcentages s&apos;additionnent, le prix est arrondi au dirham puis ramené entre le plancher et le plafond du logement.
        </p>
        <ActionForm action={saveRevenueParamsAction} submit="Enregistrer les paramètres" className="mt-4 space-y-4" testId="revenue-params">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {PERCENT_FIELDS.map((f) => (
              <label key={f.name} className="block">
                <span className={labelClass}>{f.label}</span>
                <input name={f.name} defaultValue={bpsToSignedPercent(params[f.name as keyof typeof params] as number)} inputMode="decimal" className={fieldClass} />
              </label>
            ))}
            {DAY_FIELDS.map((f) => (
              <label key={f.name} className="block">
                <span className={labelClass}>{f.label}</span>
                <input name={f.name} defaultValue={String(params[f.name as keyof typeof params])} inputMode="numeric" className={fieldClass} />
              </label>
            ))}
            <label className="block">
              <span className={labelClass}>Remplissage mesuré sur</span>
              <select name="occupancyScope" defaultValue={params.occupancyScope} className={fieldClass}>
                <option value="HOME">Le logement</option>
                <option value="ORGANIZATION">Tous les logements de l&apos;agence</option>
              </select>
            </label>
          </div>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="gapMinStay" defaultChecked={params.gapMinStay} className="size-5" />
            Nuits isolées : réduire le séjour minimum à la longueur du trou
          </label>
        </ActionForm>
      </section>
    </AdminPage>
  );
}
