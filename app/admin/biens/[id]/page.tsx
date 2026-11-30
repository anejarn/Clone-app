import { CalendarDays, CheckCircle2, ExternalLink, MapPin, Pencil } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { LicenseNotice, ManagementBadge, StatusBadge } from "@/components/admin/listings/Badges";
import { ListingTabs } from "@/components/admin/guide/ListingTabs";
import { PhotoManager } from "@/components/admin/listings/PhotoManager";
import { licenseStateNow } from "@/lib/admin/license";
import { todayInTimeZone } from "@/lib/dates";
import { fill, plural, staffDate, staffMessages, staffNumber, staffPrice } from "@/lib/i18n/staff";
import type { PropertyTypeKey } from "@/lib/labels";
import { bpsToPercent } from "@/lib/money";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { getAdminListing } from "@/lib/server/admin/listings";
import { requireAdminPage } from "@/lib/server/authz";
import { listingHref, searchHref } from "@/lib/server/cards";
import { ID_RE } from "@/lib/server/schemas";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Fiche du bien");

export default function Page({ params, searchParams }: PageProps<"/admin/biens/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { user, organizationId } = await requireAdminPage("/admin/biens");
  const locale = user.locale ?? "fr";
  const t = staffMessages(locale);
  const L = t.listings;
  const h = L.sheet;
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  // Another organization's listing is "not found", as an unknown one.
  const l = ID_RE.test(id) ? await getAdminListing(organizationId, id) : null;
  if (!l) notFound();
  const license = licenseStateNow(l);
  const notice = sp.cree ? h.created : sp.modifie ? h.saved : null;
  const type = l.propertyType ? L.propertyType[l.propertyType as PropertyTypeKey] : L.home;
  const osm = `https://www.openstreetmap.org/?mlat=${l.lat}&mlon=${l.lng}#map=17/${l.lat}/${l.lng}`;
  const groups = [...new Set(l.amenities.map((a) => a.amenity.group))];

  return (
    <AdminPage
      title={l.title}
      locale={locale}
      intro={
        <>
          <Link href="/admin/biens" className="underline underline-offset-2">
            {t.titles.Biens}
          </Link>{" "}
          · {type} · {l.place.name} · {fill(h.updatedOn, { date: staffDate(todayInTimeZone(MARRAKECH_TIMEZONE, l.updatedAt.getTime()), locale) })}
        </>
      }
    >
      <div className="space-y-5">
        <ListingTabs listingId={l.id} current="fiche" t={L.tabs} />
        {notice && (
          <p role="status" className="flex items-center gap-2 rounded-lg border border-line bg-brand-tint p-4 font-medium text-brand-deep">
            <CheckCircle2 className="size-5 shrink-0" aria-hidden="true" />
            {notice}
          </p>
        )}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1.5" data-testid="listing-badges">
            <StatusBadge status={l.status} t={L} />
            <ManagementBadge type={l.managementType} commissionBps={l.commissionBps} t={L} locale={locale} />
          </div>
          <div className="flex flex-wrap gap-3">
            {l.status === "PUBLISHED" && (
              <Link href={l.category === "HOME" ? listingHref(l.id) : searchHref(l.place.slug, { pinned: l.id })} className="inline-flex h-11 items-center gap-2 rounded-sm border border-ink px-4 font-semibold hover:bg-surface-2">
                <ExternalLink className="size-4" aria-hidden="true" />
                {h.viewOnSite}
              </Link>
            )}
            {l.category === "HOME" && (
              <Link href={`/admin/prix/apercu?bien=${l.id}`} className="inline-flex h-11 items-center gap-2 rounded-sm border border-ink px-4 font-semibold hover:bg-surface-2">
                <CalendarDays className="size-4" aria-hidden="true" />
                {h.priceCalendar}
              </Link>
            )}
            <Link href={`/admin/biens/${l.id}/modifier`} className="inline-flex h-11 items-center gap-2 rounded-sm bg-brand px-4 font-semibold text-white hover:bg-brand-strong">
              <Pencil className="size-4" aria-hidden="true" />
              {h.edit}
            </Link>
          </div>
        </div>

        <LicenseNotice fields={l} state={license} t={L} locale={locale} />

        <PhotoManager t={L.photos} listingId={l.id} photos={l.photos.map((p) => ({ id: p.id, url: p.url, alt: p.alt }))} />

        <div className="grid gap-5 lg:grid-cols-2">
          <Card title={h.home}>
            <Facts
              rows={[
                [h.type, type],
                [
                  h.capacity,
                  fill(h.capacityValue, {
                    guests: plural(t.common.guests, l.maxGuests, locale),
                    bedrooms: plural(h.bedrooms, l.bedrooms, locale),
                    beds: plural(h.beds, l.beds, locale),
                    bathrooms: staffNumber(String(l.bathrooms).replace(".", ","), locale),
                  }),
                ],
                [h.basePrice, fill(h.basePriceValue, { price: staffPrice(l.priceCents, locale) })],
                [h.cleaningFee, staffPrice(l.cleaningFeeCents, locale)],
                [h.minStay, plural(t.common.nights, l.minNights, locale)],
              ]}
            />
            <p className="mt-4 whitespace-pre-line text-ink">{l.description}</p>
          </Card>

          <Card title={h.ownerManagement}>
            <Facts
              rows={[
                [h.owner, `${l.owner.name} (${l.owner.email})`],
                [h.managementType, L.management[l.managementType]],
                [h.commission, l.managementType === "SUBLEASE" ? h.noCommission : staffNumber(`${bpsToPercent(l.commissionBps)} %`, locale)],
                [h.license, l.licenseNumber ?? h.pending],
                [h.expiry, l.licenseExpiresAt ? staffDate(l.licenseExpiresAt, locale) : "—"],
              ]}
            />
          </Card>

          <Card title={h.address}>
            <p className="flex items-start gap-2">
              <MapPin className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
              <span>
                {l.address}
                <br />
                {l.city} · {l.place.name}
              </span>
            </p>
            <p className="mt-2 text-ink-muted">
              <bdi dir="ltr">{locale === "en" ? `${l.lat}, ${l.lng}` : `${String(l.lat).replace(".", ",")}, ${String(l.lng).replace(".", ",")}`}</bdi> ·{" "}
              <a href={osm} target="_blank" rel="noreferrer" className="font-semibold text-link underline underline-offset-2">
                {h.map}
              </a>
            </p>
          </Card>

          <Card title={h.houseRules}>
            {l.houseRules ? <p className="whitespace-pre-line">{l.houseRules}</p> : <p className="text-ink-muted">{h.noRules}</p>}
          </Card>

          <Card title={h.amenities} className="lg:col-span-2">
            {groups.length === 0 ? (
              <p className="text-ink-muted">{h.noAmenities}</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {groups.map((g) => (
                  <div key={g}>
                    <p className="font-semibold">{g}</p>
                    <ul className="mt-1 list-disc ps-5">
                      {l.amenities
                        .filter((a) => a.amenity.group === g)
                        .map((a) => (
                          <li key={a.amenity.id}>{a.amenity.label}</li>
                        ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </AdminPage>
  );
}

function Card({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <section className={`rounded-lg border border-line bg-white p-4 md:p-6 ${className ?? ""}`}>
      <h2 className="mb-3 text-title-s font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Facts({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-4 gap-y-2">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-muted">{k}</dt>
          <dd className="break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
