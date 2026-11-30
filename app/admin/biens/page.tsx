import { Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { LicenseBadge, ManagementBadge, StatusBadge } from "@/components/admin/listings/Badges";
import type { LicenseStatus } from "@/lib/admin/license";
import { fill, plural, staffMessages, staffPrice } from "@/lib/i18n/staff";
import type { PropertyTypeKey } from "@/lib/labels";
import { listAdminListings, type ListingFilters } from "@/lib/server/admin/listings";
import { requireAdminPage } from "@/lib/server/authz";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Biens");

/** URL values of the filters (French, readable in the address bar) and what they mean. */
const STATUS = { brouillon: "DRAFT", publie: "PUBLISHED" } as const;
const MANAGEMENT = { mandat: "MANAGED", "sous-location": "SUBLEASE" } as const;
const LICENSE = { manquante: "MISSING", expiree: "EXPIRED", "expire-bientot": "EXPIRING", valide: "VALID" } as const satisfies Record<string, LicenseStatus>;

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const pick = <T extends Record<string, string>>(map: T, v: string): T[keyof T] | undefined => (Object.hasOwn(map, v) ? map[v as keyof T] : undefined);

export default function Page({ searchParams }: PageProps<"/admin/biens">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Search> }) {
  const { user, organizationId } = await requireAdminPage("/admin/biens");
  const locale = user.locale ?? "fr";
  const t = staffMessages(locale);
  const L = t.listings;
  const sp = await searchParams;
  const raw = { q: one(sp.q).slice(0, 100), statut: one(sp.statut), gestion: one(sp.gestion), autorisation: one(sp.autorisation) };
  const filters: ListingFilters = {
    q: raw.q || undefined,
    status: pick(STATUS, raw.statut),
    managementType: pick(MANAGEMENT, raw.gestion),
    license: pick(LICENSE, raw.autorisation),
    page: Math.min(1000, Math.max(1, Number.parseInt(one(sp.page), 10) || 1)),
  };
  const { items, total, page, pageCount } = await listAdminListings(organizationId, filters);
  const pageHref = (p: number) => `/admin/biens?${new URLSearchParams({ ...Object.fromEntries(Object.entries(raw).filter(([, v]) => v)), page: String(p) })}`;
  const select = "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 outline-none focus:border-ink focus:ring-1 focus:ring-ink";

  return (
    <AdminPage title={t.titles.Biens} intro={L.list.intro} locale={locale}>
      <div className="mb-4 flex flex-wrap justify-end gap-3">
        <Link href="/admin/biens/guide-commun" className="inline-flex h-11 items-center rounded-sm border border-ink px-4 font-semibold hover:bg-surface-2">
          {L.list.commonGuide}
        </Link>
        <Link href="/admin/biens/nouveau" className="inline-flex h-11 items-center gap-2 rounded-sm bg-brand px-5 font-semibold text-white hover:bg-brand-strong">
          <Plus className="size-4" aria-hidden="true" />
          {L.list.newListing}
        </Link>
      </div>

      <form method="get" role="search" aria-label={L.list.filterLabel} className="grid gap-3 rounded-lg border border-line bg-white p-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto] lg:items-end">
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{L.list.search}</span>
          <input name="q" type="search" defaultValue={raw.q} placeholder={L.list.placeholder} className={select} />
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{L.list.status}</span>
          <select name="statut" defaultValue={raw.statut} className={select}>
            <option value="">{L.list.allM}</option>
            <option value="publie">{L.status.PUBLISHED}</option>
            <option value="brouillon">{L.status.DRAFT}</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{L.list.managementType}</span>
          <select name="gestion" defaultValue={raw.gestion} className={select}>
            <option value="">{L.list.allM}</option>
            <option value="mandat">{L.management.MANAGED}</option>
            <option value="sous-location">{L.management.SUBLEASE}</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{L.list.license}</span>
          <select name="autorisation" defaultValue={raw.autorisation} className={select}>
            <option value="">{L.list.allF}</option>
            <option value="expiree">{L.list.expired}</option>
            <option value="expire-bientot">{L.list.expiring}</option>
            <option value="manquante">{L.list.missing}</option>
            <option value="valide">{L.list.valid}</option>
          </select>
        </label>
        <button type="submit" className="h-11 rounded-sm bg-ink px-5 font-semibold text-white hover:bg-black">
          {L.list.filter}
        </button>
      </form>

      <p className="mt-4 text-ink-muted" data-testid="listing-count">
        {plural(L.list.count, total, locale)}
        {pageCount > 1 && fill(L.list.pageOf, { page, count: pageCount })}
      </p>

      {items.length === 0 ? (
        <p className="mt-3 rounded-lg border border-line bg-white p-5 text-ink-muted">{L.list.none}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white" data-testid="listing-rows">
          {items.map((l) => (
            <li key={l.id} className="flex gap-3 p-3 md:gap-4 md:p-4">
              <div className="h-16 w-20 shrink-0 overflow-hidden rounded-sm bg-surface-3 md:h-20 md:w-28">
                {l.coverUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={l.coverUrl} alt="" className="size-full object-cover" loading="lazy" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-col gap-1 md:flex-row md:items-start md:justify-between md:gap-4">
                  <Link href={`/admin/biens/${l.id}`} className="min-w-0 font-semibold hover:underline">
                    <span className="line-clamp-2">{l.title}</span>
                  </Link>
                  <p className="shrink-0 text-body">
                    {staffPrice(l.priceCents, locale)} <span className="text-ink-muted">{L.list.perNight}</span>
                  </p>
                </div>
                <p className="mt-0.5 truncate text-caption text-ink-muted">
                  {l.propertyType ? L.propertyType[l.propertyType as PropertyTypeKey] : L.home} · {l.placeName} · {l.ownerName}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <StatusBadge status={l.status} t={L} />
                  <ManagementBadge type={l.managementType} commissionBps={l.commissionBps} t={L} locale={locale} />
                  <LicenseBadge state={l.license} t={L} />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {pageCount > 1 && (
        <nav aria-label={L.list.pages} className="mt-4 flex items-center justify-between gap-3">
          {page > 1 ? (
            <Link href={pageHref(page - 1)} className="font-semibold underline underline-offset-2">
              {L.list.previous}
            </Link>
          ) : (
            <span />
          )}
          {page < pageCount && (
            <Link href={pageHref(page + 1)} className="font-semibold underline underline-offset-2">
              {L.list.next}
            </Link>
          )}
        </nav>
      )}
    </AdminPage>
  );
}
