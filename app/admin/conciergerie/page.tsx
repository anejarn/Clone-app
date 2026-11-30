import { ImageIcon, Plus, Sparkles, Users } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { canSeePartnerPrices, SERVICE_CATEGORY_PARAM } from "@/lib/concierge/catalog";
import { fill, plural, staffMad, staffMessages, staffNumber } from "@/lib/i18n/staff";
import { localizedLanguages } from "@/lib/i18n/localized";
import { bpsToPercent } from "@/lib/money";
import { requireAdminPage } from "@/lib/server/authz";
import { listServices } from "@/lib/server/concierge/admin";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Conciergerie");

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

/**
 * The conciergerie's catalogue (Lot 4b). Associés: every service with its sale price, partner price and margin, the
 * inactive ones too, and the way to the partners and to editing. Agents: the active services with their sale price
 * only (what a guest would be told), never a partner price, a margin or a partner.
 */
export default function Page({ searchParams }: PageProps<"/admin/conciergerie">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Search> }) {
  const access = await requireAdminPage("/admin/conciergerie");
  const admin = canSeePartnerPrices(access.user.role);
  const locale = access.user.locale ?? "fr";
  const st = staffMessages(locale);
  const c = st.concierge;
  const x = c.catalog;
  const formatMad = (n: number) => staffMad(n, locale);
  const sp = await searchParams;
  const categorie = Object.hasOwn(SERVICE_CATEGORY_PARAM, one(sp.categorie)) ? one(sp.categorie) : "";
  const services = await listServices(access, { category: categorie ? SERVICE_CATEGORY_PARAM[categorie] : undefined, includeInactive: true });
  const field = "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 outline-none focus:border-ink focus:ring-1 focus:ring-ink";

  return (
    <AdminPage title={st.titles["Conciergerie"]} intro={admin ? x.introAdmin : x.introAgent} locale={locale}>
      {sp.supprime === "1" && (
        <p role="status" className="mb-4 rounded-sm bg-brand-tint p-3 font-medium text-brand-deep">
          {x.deleted}
        </p>
      )}
      {admin && (
        <div className="mb-4 flex flex-wrap justify-end gap-2">
          <Link href="/admin/conciergerie/propositions" className="inline-flex h-11 items-center gap-2 rounded-sm border border-ink bg-white px-5 font-semibold text-ink hover:bg-surface-2">
            <Sparkles className="size-4" aria-hidden="true" />
            {x.upsell}
          </Link>
          <Link href="/admin/conciergerie/gestion" className="inline-flex h-11 items-center gap-2 rounded-sm border border-ink bg-white px-5 font-semibold text-ink hover:bg-surface-2">
            <Users className="size-4" aria-hidden="true" />
            {x.partners}
          </Link>
          <Link href="/admin/conciergerie/gestion/services/nouveau" className="inline-flex h-11 items-center gap-2 rounded-sm bg-brand px-5 font-semibold text-white hover:bg-brand-strong">
            <Plus className="size-4" aria-hidden="true" />
            {x.newService}
          </Link>
        </div>
      )}

      <form method="get" role="search" aria-label={x.filterLabel} className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-white p-4">
        <label className="block min-w-48 flex-1 sm:flex-none">
          <span className="mb-1 block text-micro font-medium">{x.category}</span>
          <select name="categorie" defaultValue={categorie} className={field}>
            <option value="">{x.all}</option>
            {Object.entries(SERVICE_CATEGORY_PARAM).map(([k, cat]) => (
              <option key={k} value={k}>
                {c.category[cat]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="h-11 rounded-sm bg-ink px-5 font-semibold text-white hover:bg-black">
          {x.filter}
        </button>
      </form>

      <p className="mt-4 text-ink-muted" data-testid="service-count">
        {plural(x.count, services.length, locale)}
      </p>
      {services.length === 0 ? (
        <p className="mt-3 rounded-lg border border-line bg-white p-5 text-ink-muted">{x.none}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
          {services.map((s) => (
            <li key={s.id} className="flex flex-col gap-2 p-3 md:flex-row md:items-start md:justify-between md:px-4" data-testid="service-row" data-active={s.active}>
              <div className="min-w-0">
                {admin ? (
                  <Link href={`/admin/conciergerie/gestion/services/${s.id}`} className="font-semibold hover:underline">
                    {s.title.fr}
                  </Link>
                ) : (
                  <p className="font-semibold">{s.title.fr}</p>
                )}
                <p className="text-caption text-ink-muted">
                  {c.category[s.category]} · {c.pricing[s.pricingModel]}
                  {s.leadTimeHours > 0 && fill(x.leadTime, { n: s.leadTimeHours })}
                  {admin && s.partner && ` · ${s.partner.name}`}
                  {` · ${localizedLanguages(s.title).join(", ").toUpperCase()}`}
                </p>
                <div className="mt-1 flex flex-wrap gap-2">
                  {!s.active && <span className="rounded-pill bg-surface-3 px-2.5 py-0.5 text-micro font-semibold text-ink">{c.disabled}</span>}
                  {s.hasPhoto && (
                    <span className="inline-flex items-center gap-1 text-caption text-ink-muted">
                      <ImageIcon className="size-3.5" aria-hidden="true" />
                      {x.photo}
                    </span>
                  )}
                  {s.options.length > 0 && <span className="text-caption text-ink-muted">{plural(x.options, s.options.length, locale)}</span>}
                </div>
              </div>
              <dl className="grid shrink-0 grid-cols-3 gap-x-4 text-caption md:text-end" data-testid="service-prices">
                <div>
                  <dt className="text-ink-muted">{x.sale}</dt>
                  <dd className="font-semibold tabular-nums">{s.salePriceCents === null ? x.onQuote : formatMad(s.salePriceCents)}</dd>
                </div>
                {admin && (
                  <>
                    <div>
                      <dt className="text-ink-muted">{x.partner}</dt>
                      <dd className="tabular-nums">{s.partnerPriceCents === null ? "—" : formatMad(s.partnerPriceCents)}</dd>
                    </div>
                    <div>
                      <dt className="text-ink-muted">{x.margin}</dt>
                      <dd className="font-semibold tabular-nums" data-testid="service-margin">
                        {s.marginCents === null ? "—" : `${formatMad(s.marginCents)}${s.marginBps === null ? "" : ` (${staffNumber(`${bpsToPercent(s.marginBps)} %`, locale)})`}`}
                      </dd>
                    </div>
                  </>
                )}
              </dl>
            </li>
          ))}
        </ul>
      )}
      {admin && (
        <p className="mt-4">
          <Link href="/admin/conciergerie/demandes" className="font-semibold underline underline-offset-2">
            {x.requests}
          </Link>
        </p>
      )}
    </AdminPage>
  );
}
