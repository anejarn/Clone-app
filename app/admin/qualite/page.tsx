import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { addDays } from "@/lib/admin/calendar";
import { todayInTimeZone } from "@/lib/dates";
import { formatDate, formatMad } from "@/lib/format";
import { bpsToPercent } from "@/lib/money";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { MANDATE_STATUS_LABEL } from "@/lib/quality/labels";
import { requireAdminPage } from "@/lib/server/authz";
import { pendingApprovals } from "@/lib/server/quality/approvals";
import { listMandates } from "@/lib/server/quality/mandates";
import { listPlans } from "@/lib/server/quality/maintenance";
import { latestScores } from "@/lib/server/quality/score";
import { qualitySettings } from "@/lib/server/quality/settings";
import { listStock } from "@/lib/server/quality/stocks";
import { computeScoresAction, drawSpotCheckAction, saveQualitySettingsAction } from "./actions";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Qualité");

const day = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`));

/**
 * Qualité (Lot 11, associés): the alerts (scores in decline, consumables to restock, maintenance due, expenses waiting
 * for an owner, mandates terminated by their owner), the score of every home, the random spot-check, the mandates and
 * the organization's parameters. Each home's sheet: /admin/qualite/<id>.
 */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { organizationId } = await requireAdminPage("/admin/qualite");
  const today = todayInTimeZone(MARRAKECH_TIMEZONE);
  const [scores, settings, low, due, approvals, mandates] = await Promise.all([
    latestScores(organizationId),
    qualitySettings(organizationId),
    listStock(organizationId, { lowOnly: true }),
    listPlans(organizationId, { dueBefore: addDays(today, 30) }),
    pendingApprovals(organizationId),
    listMandates(organizationId),
  ]);
  const declining = scores.filter((s) => s.score !== null && (s.score < settings.qualityAlertBelow || (s.previous !== null && s.previous - s.score >= settings.qualityDropPoints)));
  const terminations = mandates.filter((m) => m.status === "TERMINATION_REQUESTED");
  return (
    <AdminPage title="Qualité et mandats" intro="Score qualité des logements, contrôles aléatoires, stocks, maintenance préventive, mandats des propriétaires et leurs validations.">
      <section aria-labelledby="alerts" className="space-y-2 rounded-lg border border-line bg-white p-4 md:p-6" data-testid="quality-alerts">
        <h2 id="alerts" className="text-title-s font-semibold">
          Alertes
        </h2>
        {declining.length + low.length + due.length + approvals.length + terminations.length === 0 ? (
          <p className="text-ink-muted">Aucune alerte.</p>
        ) : (
          <ul className="list-disc space-y-1 ps-5">
            {declining.map((s) => (
              <li key={`q-${s.listingId}`}>
                Score qualité de <Link href={`/admin/qualite/${s.listingId}`} className="underline">{s.listingTitle}</Link> : {s.score}/100{s.previous !== null && ` (avant : ${s.previous})`}
              </li>
            ))}
            {low.map((i) => (
              <li key={`s-${i.id}`}>
                À réapprovisionner : {i.name} ({i.quantity} {i.unit}, minimum {i.minQuantity}) — {i.listingTitle}
              </li>
            ))}
            {due.map((p) => (
              <li key={`m-${p.id}`}>
                Maintenance {p.label} — {p.listingTitle} : prévue le {day(p.nextDueOn)}
                {p.openTaskId ? " (tâche créée)" : ""}
              </li>
            ))}
            {approvals.map((a) => (
              <li key={`a-${a.id}`}>
                Dépense en attente du propriétaire : <Link href={`/admin/finances/depenses/${a.id}`} className="underline">{a.description}</Link> ({formatMad(a.amountCents)}) — {a.listingTitle}
              </li>
            ))}
            {terminations.map((m) => (
              <li key={`t-${m.id}`}>
                Mandat résilié par {m.ownerName} : <Link href={`/admin/qualite/${m.listingId}`} className="underline">{m.listingTitle}</Link>, fin le {day(m.terminationEffectiveOn!)}
                {m.ownerKeepsListing ? " (annonce à son nom : il la garde avec ses avis)" : " (annonces Sigma à retirer des plateformes)"}
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-3 pt-2">
          <ActionForm action={drawSpotCheckAction} submit="Tirer au sort un contrôle" variant="outline" label="Contrôle aléatoire" className="space-y-2" />
          <ActionForm action={computeScoresAction} submit="Recalculer les scores" variant="outline" label="Recalculer les scores" className="space-y-2" />
        </div>
      </section>

      <section aria-labelledby="scores" className="mt-8">
        <h2 id="scores" className="mb-3 text-title-s font-semibold">
          Score qualité par logement
        </h2>
        <p className="mb-3 text-caption text-ink-muted">Sur 90 jours : avis (40 %), pannes signalées (25 %), ménages à l&apos;heure (20 %), inspections conformes (15 %). Calculé chaque nuit.</p>
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full min-w-[640px] text-body" data-testid="quality-scores">
            <thead>
              <tr className="border-b border-line text-caption text-ink-muted">
                <th className="px-3 py-2 text-start font-medium">Logement</th>
                <th className="px-3 py-2 text-end font-medium">Score</th>
                <th className="px-3 py-2 text-end font-medium">Avis</th>
                <th className="px-3 py-2 text-end font-medium">Pannes</th>
                <th className="px-3 py-2 text-end font-medium">Ménage</th>
                <th className="px-3 py-2 text-end font-medium">Inspections</th>
              </tr>
            </thead>
            <tbody>
              {scores.map((s) => (
                <tr key={s.listingId} className="border-t border-line-soft">
                  <td className="px-3 py-2">
                    <Link href={`/admin/qualite/${s.listingId}`} className="font-medium underline underline-offset-2">
                      {s.listingTitle}
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-end font-semibold">{s.score ?? "–"}</td>
                  {(["reviews", "problems", "cleaning", "inspections"] as const).map((k) => (
                    <td key={k} className="px-3 py-2 text-end">
                      {s.components?.[k] == null ? "–" : Math.round(s.components[k]!)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="mandates" className="mt-8">
        <h2 id="mandates" className="mb-3 text-title-s font-semibold">
          Mandats
        </h2>
        {mandates.length === 0 ? (
          <p className="text-ink-muted">Aucun mandat enregistré : ouvrez la fiche qualité d&apos;un logement.</p>
        ) : (
          <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="mandates">
            {mandates.map((m) => (
              <li key={m.id} className="p-3">
                <Link href={`/admin/qualite/${m.listingId}`} className="font-semibold underline underline-offset-2">
                  {m.listingTitle}
                </Link>{" "}
                · {m.ownerName} · {m.typeLabel} · {bpsToPercent(m.commissionBps)} %{m.ownerNameListing && " · annonces au nom du propriétaire"} · {MANDATE_STATUS_LABEL[m.status]}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="settings" className="mt-8 max-w-2xl rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="settings" className="mb-3 text-title-s font-semibold">
          Paramètres
        </h2>
        <ActionForm action={saveQualitySettingsAction} submit="Enregistrer" label="Paramètres qualité et mandats">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="q-full" className={labelClass}>
                Commission par défaut, gestion complète (%)
              </label>
              <input id="q-full" name="fullCommission" defaultValue={bpsToPercent(settings.defaultCommissionBps)} className={fieldClass} inputMode="decimal" />
            </div>
            <div>
              <label htmlFor="q-remote" className={labelClass}>
                Commission par défaut, gestion à distance (%)
              </label>
              <input id="q-remote" name="remoteCommission" defaultValue={bpsToPercent(settings.remoteCommissionBps)} className={fieldClass} inputMode="decimal" />
            </div>
            <div>
              <label htmlFor="q-notice" className={labelClass}>
                Préavis de résiliation (jours, à valider avec l&apos;avocat)
              </label>
              <input id="q-notice" name="noticeDays" defaultValue={settings.mandateNoticeDays} className={fieldClass} inputMode="numeric" />
            </div>
            <div>
              <label htmlFor="q-below" className={labelClass}>
                Alerte sous le score
              </label>
              <input id="q-below" name="alertBelow" defaultValue={settings.qualityAlertBelow} className={fieldClass} inputMode="numeric" />
            </div>
            <div>
              <label htmlFor="q-drop" className={labelClass}>
                Alerte sur une baisse de (points)
              </label>
              <input id="q-drop" name="dropPoints" defaultValue={settings.qualityDropPoints} className={fieldClass} inputMode="numeric" />
            </div>
          </div>
        </ActionForm>
      </section>
    </AdminPage>
  );
}
