import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { box, SyndicTabs, tableClass, td, th } from "@/components/admin/syndic/SyndicTabs";
import { fill, staffMad, staffNumber } from "@/lib/i18n/staff";
import { coproAccounts } from "@/lib/server/syndic/accounts";
import { coproStructure } from "@/lib/server/syndic/setup";
import { requireAdminPage } from "@/lib/server/authz";
import { staffCopro } from "@/lib/server/syndic/staff-context";
import { staffTitle } from "@/lib/server/staff-metadata";
import { bpsText } from "@/lib/syndic/votes";

export const generateMetadata = staffTitle("Copropriété");

/** A copropriété's overview (V2-5): collection, balances per lot, and what is still to set up (keys, owners). */
export default function Page(props: PageProps<"/admin/syndic/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/syndic/[id]">) {
  const { id } = await params;
  const { access, locale, t, copro } = await staffCopro(await requireAdminPage("/admin/syndic"), id);
  const [acc, s] = await Promise.all([coproAccounts(access.organizationId, id), coproStructure(access.organizationId, id)]);
  const badKeys = s.keys.filter((k) => !k.ok);
  const badLots = s.lots.filter((l) => !l.sharesOk).length;
  const kpis: [string, string, string?][] = [
    [t.overview.collection, staffNumber(bpsText(acc.collectionRateBps), locale), t.overview.collectionHelp],
    [t.overview.dueCalled, staffMad(acc.dueCalledCents, locale)],
    [t.overview.outstanding, staffMad(acc.outstandingCents, locale)],
    [t.overview.overdue, staffMad(acc.overdueCents, locale)],
    [t.overview.arrears, String(acc.ownersInArrears)],
    [t.overview.advance, staffMad(acc.advanceCents, locale)],
  ];
  return (
    <AdminPage title={copro.name} intro={[copro.address, copro.city].filter(Boolean).join(", ")} locale={locale}>
      <SyndicTabs coproId={id} active="overview" t={t} />
      <dl className="mb-6 grid gap-3 sm:grid-cols-3" data-testid="syndic-kpis">
        {kpis.map(([k, v, help]) => (
          <div key={k} className={box}>
            <dt className="text-caption text-ink-muted">{k}</dt>
            <dd className="text-title-s font-semibold">{v}</dd>
            {help && <dd className="text-micro text-ink-muted">{help}</dd>}
          </div>
        ))}
      </dl>
      <section className={`${box} mb-6`} aria-labelledby="checks">
        <h2 id="checks" className="mb-2 font-semibold">
          {t.overview.checks}
        </h2>
        {badKeys.length === 0 && badLots === 0 ? (
          <p>{t.overview.allGood}</p>
        ) : (
          <ul className="list-disc ps-5 text-error">
            {badKeys.map((k) => (
              <li key={k.id}>{fill(t.overview.keyBad, { name: k.name, sum: k.sum, total: k.totalTantiemes })}</li>
            ))}
            {badLots > 0 && <li>{fill(t.overview.lotsBad, { n: badLots })}</li>}
          </ul>
        )}
      </section>
      <section aria-labelledby="lots">
        <h2 id="lots" className="mb-3 text-title-s font-semibold">
          {t.overview.lots}
        </h2>
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className={tableClass} data-testid="syndic-lot-balances">
            <thead>
              <tr className="border-b border-line">
                <th className={th}>{t.overview.lot}</th>
                <th className={`${th} text-end`}>{t.overview.left}</th>
                <th className={`${th} text-end`}>{t.overview.late}</th>
              </tr>
            </thead>
            <tbody>
              {acc.lots.map((l) => (
                <tr key={l.lotId} className="border-b border-line-soft">
                  <td className={td}>{l.number}</td>
                  <td className={`${td} text-end`}>{staffMad(l.outstandingCents, locale)}</td>
                  <td className={`${td} text-end ${l.overdueCents > 0 ? "font-semibold text-error" : ""}`}>{staffMad(l.overdueCents, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </AdminPage>
  );
}
