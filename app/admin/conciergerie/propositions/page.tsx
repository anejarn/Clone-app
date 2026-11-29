import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { UpsellHomesForm, UpsellSettingsForm } from "@/components/admin/upsell/UpsellForms";
import { formatBps } from "@/lib/dashboard/metrics";
import { formatMad } from "@/lib/format";
import { requireAdminPage } from "@/lib/server/authz";
import { upsellConversion, upsellSettingsView } from "@/lib/server/upsell/admin";
import { UPSELL_MOMENT_LABEL } from "@/lib/upsell/moments";
import type { UpsellStats } from "@/lib/upsell/stats";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Ventes au bon moment");

const num = "px-3 py-2 text-right tabular-nums";

/**
 * « Ventes au bon moment » (Lot 9b, associés): the conversion of the proposals (sent with an automatic message → a
 * request made from it), the moments and their services, the preparation time and the homes opted out.
 */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

function StatsTable({ title, stats, testId }: { title: string; stats: UpsellStats; testId: string }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-white" data-testid={testId}>
      <table className="w-full min-w-[640px] text-body">
        <caption className="px-3 py-3 text-left font-semibold">{title}</caption>
        <thead className="bg-surface-2 text-caption text-ink-muted">
          <tr>
            <th scope="col" className="px-3 py-2 text-left font-medium">
              Moment
            </th>
            <th scope="col" className={num}>
              Propositions envoyées
            </th>
            <th scope="col" className={num}>
              Suivies d&apos;une demande
            </th>
            <th scope="col" className={num}>
              Conversion
            </th>
            <th scope="col" className={num}>
              Demandes confirmées
            </th>
            <th scope="col" className={num}>
              Chiffre d&apos;affaires
            </th>
            <th scope="col" className={num}>
              Marge
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {stats.byMoment.map((m) => (
            <tr key={m.trigger}>
              <th scope="row" className="px-3 py-2 text-left font-normal">
                {UPSELL_MOMENT_LABEL[m.trigger]}
              </th>
              <td className={num}>{m.sent}</td>
              <td className={num}>{m.converted}</td>
              <td className={num}>{formatBps(m.conversionBps)}</td>
              <td className={num}>{m.confirmed}</td>
              <td className={num}>{formatMad(m.saleCents)}</td>
              <td className={num}>{formatMad(m.marginCents)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t-2 border-line font-semibold">
          <tr>
            <th scope="row" className="px-3 py-2 text-left">
              Total
            </th>
            <td className={num} data-testid={`${testId}-sent`}>
              {stats.total.sent}
            </td>
            <td className={num}>{stats.total.converted}</td>
            <td className={num} data-testid={`${testId}-rate`}>
              {formatBps(stats.total.conversionBps)}
            </td>
            <td className={num}>{stats.total.confirmed}</td>
            <td className={num}>{formatMad(stats.total.saleCents)}</td>
            <td className={num}>{formatMad(stats.total.marginCents)}</td>
          </tr>
        </tfoot>
      </table>
      <p className="border-t border-line px-3 py-2 text-caption text-ink-muted">
        Demandes faites depuis la proposition affichée dans le guide, sans message : {stats.guideOnly.requests} (dont {stats.guideOnly.confirmed} confirmées, {formatMad(stats.guideOnly.marginCents)} de
        marge).
      </p>
    </div>
  );
}

async function Content() {
  const access = await requireAdminPage("/admin/conciergerie/propositions");
  const [view, last30, all] = await Promise.all([upsellSettingsView(access), upsellConversion(access.organizationId, 30), upsellConversion(access.organizationId, null)]);
  return (
    <AdminPage
      title="Ventes au bon moment"
      intro="Des services proposés automatiquement au bon moment du séjour : avec le message automatique de ce moment (lien vers le guide, service présélectionné) et dans le guide d'accueil tant que le moment dure."
    >
      <p className="mb-6">
        <Link href="/admin/conciergerie" className="font-semibold underline underline-offset-2">
          ← Catalogue des services
        </Link>
      </p>
      <div className="space-y-8">
        <section aria-labelledby="conv-title" className="space-y-4">
          <h2 id="conv-title" className="text-title-m font-semibold">
            Conversion
          </h2>
          <p className="text-ink-muted">
            Une proposition est « envoyée » quand son message automatique est préparé (envoyé par un fournisseur, ou en attente dans « À envoyer » tant qu&apos;aucun n&apos;est choisi). Elle est
            « suivie d&apos;une demande » quand le voyageur demande un service depuis le lien du message ou la proposition du guide. Chiffre d&apos;affaires et marge : demandes confirmées ou
            réalisées.
          </p>
          <StatsTable title="Les 30 derniers jours" stats={last30} testId="upsell-stats-30" />
          <StatsTable title="Depuis le début" stats={all} testId="upsell-stats-all" />
        </section>
        <section aria-labelledby="settings-title" className="space-y-4">
          <h2 id="settings-title" className="text-title-m font-semibold">
            Moments et services proposés
          </h2>
          <p className="text-ink-muted">
            Pour chaque moment, cochez-le et choisissez les services du catalogue à proposer. Les arrivées anticipées et départs tardifs (des services du catalogue, avec leur prix) ne sont proposés
            que si le planning de ménage le permet. Un service déjà demandé par le voyageur n&apos;est pas reproposé.
          </p>
          {view.services.length === 0 ? (
            <p className="text-ink-muted">Aucun service dans le catalogue : créez-en d&apos;abord dans Conciergerie.</p>
          ) : (
            <UpsellSettingsForm moments={view.moments} services={view.services} prepMinutes={view.prepMinutes} />
          )}
        </section>
        <section aria-labelledby="homes-title" className="space-y-4">
          <h2 id="homes-title" className="text-title-m font-semibold">
            Biens concernés
          </h2>
          <UpsellHomesForm homes={view.homes} />
        </section>
      </div>
    </AdminPage>
  );
}
