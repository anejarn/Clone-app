import Link from "next/link";
import { SOURCE_LABEL } from "@/lib/admin/booking-sources";
import { formatBps, type ListingRow } from "@/lib/dashboard/metrics";
import { PERIOD_KEYS, PERIOD_LABEL, periodText } from "@/lib/dashboard/period";
import { REVIEW_SOURCE_LABEL } from "@/lib/reviews/labels";
import { formatMad, formatRating, pluralize } from "@/lib/format";
import type { DashboardIndicators } from "@/lib/server/admin/dashboard";

/**
 * The associés' indicators on the dashboard (Lot 8b): period and home filters (a plain GET form, works without
 * JavaScript), the four headline figures, revenue by source, by home, and the reviews. Figures, not charts: every
 * value is text, in tables a screen reader reads row by row.
 */

const money = (c: number | null) => (c === null ? "—" : formatMad(c));
const input = "h-11 rounded-sm border border-ink-faint bg-white px-3";
const th = "px-3 py-2 font-medium";
const num = "px-3 py-2 text-right tabular-nums";

export function Indicators({ data }: { data: DashboardIndicators }) {
  const { period, metrics: m, reviews } = data;
  const home = data.listingId ? data.listings.find((l) => l.id === data.listingId)?.title : null;
  const tiles = [
    {
      label: "Taux d'occupation",
      value: formatBps(m.occupancyBps),
      testId: "kpi-occupancy",
      note: `${pluralize(m.soldNights, "nuit vendue", "nuits vendues")} sur ${pluralize(m.availableNights, "nuit disponible", "nuits disponibles")}`,
    },
    {
      label: "Prix moyen par nuit (ADR)",
      value: money(m.adrCents),
      testId: "kpi-adr",
      note: "revenu d'hébergement ÷ nuits vendues avec montant",
    },
    {
      label: "Revenu par nuit disponible (RevPAR)",
      value: money(m.revparCents),
      testId: "kpi-revpar",
      note: "revenu d'hébergement ÷ nuits disponibles",
    },
    {
      label: "Revenu d'hébergement",
      value: formatMad(m.revenueCents),
      testId: "kpi-revenue",
      note: `${formatMad(m.grossCents)} ménage compris · dont ${formatMad(m.platformFeeCents)} de frais de plateformes`,
    },
  ];
  return (
    <section className="mb-8 space-y-6" aria-labelledby="indicators-title" data-testid="dashboard-indicators">
      <div>
        <h2 id="indicators-title" className="text-title font-semibold">
          Indicateurs
        </h2>
        <p className="mt-1 text-ink-muted" data-testid="indicators-period">
          {PERIOD_LABEL[period.key]}, {periodText(period)} ({pluralize(period.days, "nuit", "nuits")}) · {home ?? `tous les biens (${m.homes})`}
        </p>
      </div>

      <form method="get" className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-white p-4" aria-label="Période et bien des indicateurs">
        <label className="text-micro font-medium">
          Période
          <select name="periode" defaultValue={period.key} className={`${input} mt-1 block`}>
            {PERIOD_KEYS.map((k) => (
              <option key={k} value={k}>
                {PERIOD_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-micro font-medium">
          Du (dates choisies)
          <input type="date" name="du" defaultValue={period.from} className={`${input} mt-1 block`} />
        </label>
        <label className="text-micro font-medium">
          Au (inclus)
          <input type="date" name="au" defaultValue={period.to} className={`${input} mt-1 block`} />
        </label>
        <label className="text-micro font-medium">
          Bien
          <select name="bien" defaultValue={data.listingId ?? ""} className={`${input} mt-1 block max-w-64`}>
            <option value="">Tous les biens</option>
            {data.listings.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="h-11 rounded-sm bg-ink px-4 font-semibold text-white">
          Afficher
        </button>
        <p className="basis-full text-caption text-ink-muted">Les dates « Du » et « Au » ne servent que pour « Dates choisies ».</p>
      </form>
      {period.error && (
        <p role="alert" className="rounded-sm border border-error bg-white px-4 py-3 font-medium text-error" data-testid="period-error">
          {period.error} Affichage du mois en cours.
        </p>
      )}

      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((t) => (
          <li key={t.testId} data-testid={t.testId} className="rounded-lg border border-line bg-white p-5">
            <p className="font-medium">{t.label}</p>
            <p className="mt-3 text-display font-semibold" data-value>
              {t.value}
            </p>
            <p className="mt-1 text-caption text-ink-muted">{t.note}</p>
          </li>
        ))}
      </ul>
      <p className="text-caption text-ink-muted" data-testid="indicators-notes">
        Nuits disponibles = {pluralize(m.capacityNights, "nuit", "nuits")} des biens − {pluralize(m.ownerBlockedNights, "nuit bloquée", "nuits bloquées")} par les propriétaires
        {m.platformBlockedNights > 0 && ` − ${pluralize(m.platformBlockedNights, "nuit bloquée", "nuits bloquées")} sur une plateforme`}. Hébergement = séjour hors ménage et hors taxe de séjour ; un séjour à
        cheval sur deux périodes compte pour ses nuits dans chacune.
        {m.nightsWithoutAmount > 0 && <strong className="font-semibold text-ink"> {pluralize(m.nightsWithoutAmount, "nuit vendue n'a", "nuits vendues n'ont")} pas encore de montant (à compléter dans Finances) : elles comptent dans l&apos;occupation, pas dans le revenu.</strong>}
        {m.cancelledRetainedCents > 0 && ` Montant conservé des annulations : ${formatMad(m.cancelledRetainedCents)} (hors indicateurs).`}
      </p>

      <div className="grid gap-6 xl:grid-cols-2">
        <section aria-labelledby="by-source-title">
          <h3 id="by-source-title" className="mb-3 text-title-s font-semibold">
            Chiffre d&apos;affaires par source
          </h3>
          <div className="overflow-x-auto rounded-lg border border-line bg-white" role="region" aria-labelledby="by-source-title" tabIndex={0}>
            <table className="w-full min-w-[560px] text-body" data-testid="revenue-by-source">
              <thead>
                <tr className="border-b border-line text-left text-caption text-ink-muted">
                  <th className={th}>Source</th>
                  <th className={`${th} text-right`}>Nuits vendues</th>
                  <th className={`${th} text-right`}>Hébergement</th>
                  <th className={`${th} text-right`}>Part</th>
                  <th className={`${th} text-right`}>Prix moyen</th>
                  <th className={`${th} text-right`}>Frais plateformes</th>
                </tr>
              </thead>
              <tbody>
                {m.bySource.map((s) => (
                  <tr key={s.source} className="border-t border-line-soft" data-testid="source-row" data-source={s.source}>
                    <td className="px-3 py-2">{SOURCE_LABEL[s.source]}</td>
                    <td className={num}>{s.soldNights}</td>
                    <td className={num} data-revenue>
                      {formatMad(s.revenueCents)}
                    </td>
                    <td className={num}>{formatBps(s.shareBps)}</td>
                    <td className={num}>{money(s.adrCents)}</td>
                    <td className={num}>{formatMad(s.platformFeeCents)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line font-semibold">
                  <td className="px-3 py-2">Total</td>
                  <td className={num}>{m.soldNights}</td>
                  <td className={num}>{formatMad(m.revenueCents)}</td>
                  <td className={num}>{m.revenueCents > 0 ? formatBps(10_000) : "—"}</td>
                  <td className={num}>{money(m.adrCents)}</td>
                  <td className={num}>{formatMad(m.platformFeeCents)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        <section aria-labelledby="reviews-title" data-testid="reviews-summary">
          <h3 id="reviews-title" className="mb-3 text-title-s font-semibold">
            Avis des voyageurs
          </h3>
          <div className="rounded-lg border border-line bg-white p-5">
            {reviews.period.count === 0 ? (
              <p className="text-ink-muted" data-testid="reviews-empty">
                Aucun avis sur la période.
              </p>
            ) : (
              <>
                <p className="text-display font-semibold" data-testid="reviews-average">
                  {formatRating(reviews.period.averageHundredths! / 100)} / 5
                </p>
                <p className="text-caption text-ink-muted">{pluralize(reviews.period.count, "avis reçu", "avis reçus")} sur la période</p>
                {reviews.bySource.length > 0 && (
                  <table className="mt-4 w-full max-w-sm text-body" data-testid="reviews-by-source">
                    <caption className="sr-only">Avis de la période par source</caption>
                    <tbody>
                      {reviews.bySource.map((s) => (
                        <tr key={s.source}>
                          <th scope="row" className="py-1 text-left font-normal">
                            {REVIEW_SOURCE_LABEL[s.source]}
                          </th>
                          <td className="py-1 text-right tabular-nums">{s.count}</td>
                          <td className="py-1 pl-3 text-right tabular-nums">{s.averageHundredths === null ? "—" : `${formatRating(s.averageHundredths / 100)} / 5`}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <table className="mt-4 w-full max-w-xs text-body">
                  <caption className="sr-only">Avis de la période par note</caption>
                  <tbody>
                    {reviews.period.distribution.map((d) => (
                      <tr key={d.rating}>
                        <th scope="row" className="py-1 text-left font-normal">
                          {pluralize(d.rating, "étoile", "étoiles")}
                        </th>
                        <td className="py-1 text-right tabular-nums">{d.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            <p className="mt-4 text-caption text-ink-muted">
              {reviews.allTime.count === 0
                ? "Aucun avis depuis l'ouverture."
                : `Depuis l'ouverture : ${formatRating(reviews.allTime.averageHundredths! / 100)} / 5 sur ${pluralize(reviews.allTime.count, "avis", "avis")}.`}{" "}
              Avis du site Sigma, du guide d&apos;accueil (après le départ) et des plateformes saisis à la main ; la lecture automatique des avis des plateformes viendra avec leurs API (V3).
            </p>
            <p className="mt-2 text-caption">
              <Link href={reviews.toAnswer > 0 ? "/admin/avis?statut=a-repondre" : "/admin/avis"} className="font-semibold underline underline-offset-2" data-testid="reviews-to-answer">
                {reviews.toAnswer > 0 ? `${pluralize(reviews.toAnswer, "avis sans réponse", "avis sans réponse")} (guide et plateformes)` : "Voir les avis et répondre"}
              </Link>
            </p>
          </div>
        </section>
      </div>

      {!data.listingId && m.byListing.length > 1 && <ByListing rows={m.byListing} titles={new Map(data.listings.map((l) => [l.id, l.title]))} />}
    </section>
  );
}

function ByListing({ rows, titles }: { rows: ListingRow[]; titles: Map<string, string> }) {
  const sorted = [...rows].sort((a, b) => b.revenueCents - a.revenueCents || (titles.get(a.listingId) ?? "").localeCompare(titles.get(b.listingId) ?? "", "fr"));
  return (
    <section aria-labelledby="by-listing-title">
      <h3 id="by-listing-title" className="mb-3 text-title-s font-semibold">
        Par bien
      </h3>
      <div className="overflow-x-auto rounded-lg border border-line bg-white" role="region" aria-labelledby="by-listing-title" tabIndex={0}>
        <table className="w-full min-w-[720px] text-body" data-testid="indicators-by-listing">
          <thead>
            <tr className="border-b border-line text-left text-caption text-ink-muted">
              <th className={th}>Bien</th>
              <th className={`${th} text-right`}>Occupation</th>
              <th className={`${th} text-right`}>Nuits vendues / disponibles</th>
              <th className={`${th} text-right`}>Bloquées propriétaire</th>
              <th className={`${th} text-right`}>Hébergement</th>
              <th className={`${th} text-right`}>Prix moyen</th>
              <th className={`${th} text-right`}>RevPAR</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.listingId} className="border-t border-line-soft" data-testid="listing-row" data-listing={r.listingId}>
                <td className="px-3 py-2">{titles.get(r.listingId)}</td>
                <td className={num}>{formatBps(r.occupancyBps)}</td>
                <td className={num}>
                  {r.soldNights} / {r.availableNights}
                </td>
                <td className={num}>{r.ownerBlockedNights}</td>
                <td className={num}>{formatMad(r.revenueCents)}</td>
                <td className={num}>{money(r.adrCents)}</td>
                <td className={num}>{money(r.revparCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
