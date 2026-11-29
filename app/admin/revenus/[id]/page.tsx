import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { SuggestionsForm } from "@/components/revenue/SuggestionsForm";
import { formatDateTime, formatMad } from "@/lib/format";
import { bpsToPercent, centimesToDirhams } from "@/lib/money";
import { isoNight } from "@/lib/pricing";
import { DEFAULT_DAILY_CAP_BPS } from "@/lib/revenue";
import { staffToday } from "@/lib/server/admin/bookings";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { changeHistory, homeReport, pendingSuggestions } from "@/lib/server/revenue/views";
import { ID_RE } from "@/lib/server/schemas";
import { decideSuggestionsAction, refreshSuggestionsAction, removeRevenueHomeAction, saveRevenueHomeAction, undoBatchAction } from "../actions";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Revenus du logement");

const fr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const ratio = (bps: number | null) => (bps === null ? "—" : `${bpsToPercent(Math.abs(bps))} %`);
const delta = (bps: number | null) => (bps === null ? "—" : `${bps > 0 ? "+" : bps < 0 ? "−" : ""}${bpsToPercent(Math.abs(bps))} %`);
const money = (c: number | null) => (c === null ? "—" : formatMad(c));
const ORIGIN = { ACCEPTED: "Suggestions acceptées", AUTO: "Mode automatique", UNDO: "Annulation" } as const;

/** A home's revenue management (Lot 12, associés): settings, suggestions to validate, history with undo, monthly report. */
export default function Page({ params }: PageProps<"/admin/revenus/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { organizationId } = await requireAdminPage("/admin/revenus");
  const { id } = await params;
  if (!ID_RE.test(id)) notFound();
  const listing = await db.listing.findFirst({
    where: { id, organizationId, category: "HOME" },
    select: { id: true, title: true, priceCents: true, minNights: true, revenueListing: { select: { floorCents: true, ceilingCents: true, mode: true, maxDailyChangeBps: true, lastAutoRunOn: true } } },
  });
  if (!listing) notFound();
  const today = isoNight(staffToday());
  const managed = listing.revenueListing;
  const [suggestions, history, report] = await Promise.all([pendingSuggestions(organizationId, id, today), changeHistory(organizationId, id, today), homeReport(organizationId, id, today)]);
  return (
    <AdminPage title={listing.title} intro={`Gestion des revenus · prix de base ${formatMad(listing.priceCents)} (modifiable dans Biens) · séjour minimum ${listing.minNights} nuit${listing.minNights > 1 ? "s" : ""}`}>
      <Link href="/admin/revenus" className="mb-4 inline-block font-medium underline underline-offset-2">
        Retour à Revenus
      </Link>
      <div className="grid gap-6 lg:grid-cols-[1fr_2fr]">
        <section aria-labelledby="settings" className="rounded-lg border border-line bg-white p-4 md:p-6">
          <h2 id="settings" className="text-title-s font-semibold">
            Réglages
          </h2>
          <ActionForm action={saveRevenueHomeAction.bind(null, id)} submit={managed ? "Enregistrer" : "Activer la gestion des revenus"} className="mt-3 space-y-3" testId="revenue-home-form">
            <label className="block">
              <span className={labelClass}>Prix plancher convenu avec le propriétaire (MAD)</span>
              <input name="floor" required inputMode="decimal" defaultValue={centimesToDirhams(managed?.floorCents ?? Math.max(100, Math.round(listing.priceCents * 0.7)))} className={fieldClass} />
            </label>
            <label className="block">
              <span className={labelClass}>Prix plafond (MAD)</span>
              <input name="ceiling" required inputMode="decimal" defaultValue={centimesToDirhams(managed?.ceilingCents ?? listing.priceCents * 2)} className={fieldClass} />
            </label>
            <label className="block">
              <span className={labelClass}>Mode</span>
              <select name="mode" defaultValue={managed?.mode ?? "SUGGEST"} className={fieldClass}>
                <option value="SUGGEST">Suggestions à valider</option>
                <option value="AUTO">Automatique (appliqué chaque jour)</option>
              </select>
            </label>
            <label className="block">
              <span className={labelClass}>Mode automatique : variation maximale par jour (%)</span>
              <input name="cap" required inputMode="decimal" defaultValue={bpsToPercent(managed?.maxDailyChangeBps ?? DEFAULT_DAILY_CAP_BPS)} className={fieldClass} />
            </label>
          </ActionForm>
          {managed && (
            <>
              {managed.lastAutoRunOn && <p className="mt-3 text-caption text-ink-muted">Dernier passage automatique : {fr(isoNight(managed.lastAutoRunOn))}</p>}
              <ActionForm action={refreshSuggestionsAction.bind(null, id)} submit="Recalculer les suggestions" variant="outline" className="mt-4 space-y-2" testId="refresh-home" />
              <ActionForm
                action={removeRevenueHomeAction.bind(null, id)}
                submit="Retirer de la gestion des revenus"
                variant="link"
                className="mt-4 space-y-2"
                confirmText="Retirer ce logement ? Les prix par nuit à venir fixés par la gestion des revenus seront supprimés."
              />
            </>
          )}
        </section>

        <section aria-labelledby="suggestions" className="rounded-lg border border-line bg-white p-4 md:p-6">
          <h2 id="suggestions" className="text-title-s font-semibold">
            Suggestions à valider
          </h2>
          <div className="mt-3">
            {!managed ? (
              <p className="text-ink-muted">Indiquez le prix plancher et le prix plafond pour recevoir des suggestions.</p>
            ) : managed.mode === "AUTO" ? (
              <p className="text-ink-muted">Mode automatique : les suggestions sont appliquées chaque matin, dans la limite de ±{bpsToPercent(managed.maxDailyChangeBps)} % par jour.</p>
            ) : (
              <SuggestionsForm action={decideSuggestionsAction.bind(null, id)} rows={suggestions} />
            )}
          </div>
        </section>
      </div>

      <section aria-labelledby="history" className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="history" className="text-title-s font-semibold">
          Historique des prix
        </h2>
        {history.length === 0 ? (
          <p className="mt-2 text-ink-muted">Aucun prix modifié par la gestion des revenus.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line" data-testid="revenue-history">
            {history.map((b) => (
              <li key={b.batchId} className="flex flex-col gap-2 py-3 md:flex-row md:items-start md:justify-between" data-testid="revenue-batch">
                <div>
                  <p className="font-medium">
                    {ORIGIN[b.origin]} · {b.nights} nuit{b.nights > 1 ? "s" : ""} du {fr(b.first)} au {fr(b.last)}
                    {b.undone && <span className="ms-2 rounded-pill bg-surface-3 px-2 py-0.5 text-micro">annulé</span>}
                  </p>
                  <p className="text-caption text-ink-muted">
                    {formatDateTime(b.at)} · {b.actorName ?? "automatique"} · {b.sample.map((s) => `${fr(s.night)} : ${formatMad(s.liveBeforeCents)} → ${formatMad(s.liveAfterCents)}`).join(" ; ")}
                    {b.nights > b.sample.length && " …"}
                  </p>
                </div>
                {b.undoable && <ActionForm action={undoBatchAction.bind(null, b.batchId)} submit="Annuler" variant="outline" className="shrink-0 space-y-2" confirmText="Remettre les prix d'avant sur ces nuits ?" />}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="report" className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="report" className="text-title-s font-semibold">
          Rapport mensuel
        </h2>
        <p className="mt-1 text-caption text-ink-muted">Revenu par nuit disponible (RevPAR), prix moyen par nuit vendue (ADR) et remplissage, comme au tableau de bord.</p>
        {/* Scrolls sideways on a phone: focusable so the keyboard can scroll it too. */}
        <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label="Rapport mensuel, défilement horizontal">
          <table className="w-full min-w-[760px] text-body" data-testid="revenue-report">
            <thead>
              <tr className="border-b border-line text-left text-caption text-ink-muted">
                <th className="py-2 pe-3 font-medium">Mois</th>
                <th className="py-2 pe-3 font-medium">Remplissage</th>
                <th className="py-2 pe-3 font-medium">ADR</th>
                <th className="py-2 pe-3 font-medium">RevPAR</th>
                <th className="py-2 pe-3 font-medium">vs mois précédent</th>
                <th className="py-2 pe-3 font-medium">vs l&apos;an dernier</th>
                <th className="py-2 font-medium">Suggestions acceptées</th>
              </tr>
            </thead>
            <tbody>
              {[...report].reverse().map((r) => (
                <tr key={r.month} className="border-b border-line last:border-0" data-testid="report-row" data-month={r.month}>
                  <td className="py-2 pe-3">{monthLabel(r.month)}</td>
                  <td className="py-2 pe-3">{ratio(r.occupancyBps)}</td>
                  <td className="py-2 pe-3">{money(r.adrCents)}</td>
                  <td className="py-2 pe-3 font-semibold">{money(r.revparCents)}</td>
                  <td className="py-2 pe-3">{delta(r.revparVsPreviousBps)}</td>
                  <td className="py-2 pe-3">{r.revparLastYearCents === null ? "—" : `${delta(r.revparVsLastYearBps)} (${formatMad(r.revparLastYearCents)})`}</td>
                  <td className="py-2">
                    {r.accepted.accepted} à la main · {r.accepted.automatic} automatiques
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </AdminPage>
  );
}
