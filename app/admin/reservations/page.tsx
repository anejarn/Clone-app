import { CalendarDays, Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { bookingTitle } from "@/components/admin/bookings/BookingDetail";
import { SourceBadge } from "@/components/admin/bookings/SourceBadge";
import { isoDay, parseDay } from "@/lib/admin/calendar";
import { canSeeBookingAmounts, canWriteBookings } from "@/lib/admin/sections";
import { fill, plural, staffDate, staffMessages, staffPrice, type StaffLocale } from "@/lib/i18n/staff";
import type { BookingSource } from "@/lib/generated/prisma/enums";
import { entryListings, listStaffBookings, staffToday, type StaffBookingFilters } from "@/lib/server/admin/bookings";
import { requireAdminPage } from "@/lib/server/authz";
import { staffHomeScope } from "@/lib/server/operations/supervision";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Réservations");

/** URL values of the filters (French, readable in the address bar) and what they mean. */
const SOURCE = {
  directe: "DIRECT",
  airbnb: "AIRBNB",
  booking: "BOOKING",
  agoda: "AGODA",
  tripcom: "TRIPCOM",
  expedia: "EXPEDIA",
  autre: "OTHER",
  proprietaire: "OWNER",
} as const satisfies Record<string, BookingSource>;
const STATUS = { confirmees: "CONFIRMED", annulees: "CANCELLED", toutes: "ALL" } as const;

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const pick = <T extends Record<string, string>>(map: T, v: string): T[keyof T] | undefined => (Object.hasOwn(map, v) ? map[v as keyof T] : undefined);
const day = (s: string, locale: StaffLocale) => staffDate(parseDay(s)!, locale);

export default function Page({ searchParams }: PageProps<"/admin/reservations">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Search> }) {
  const access = await requireAdminPage("/admin/reservations");
  const { user, organizationId } = access;
  const locale = user.locale ?? "fr";
  const t = staffMessages(locale);
  const l = t.bookings.list;
  const sp = await searchParams;
  const today = staffToday();
  // An agent: the bookings of the homes of their tasks and of their portfolio only.
  const scope = await staffHomeScope(access);
  const listings = (await entryListings(organizationId)).filter((l) => !scope || scope.includes(l.id));
  // No "du" in the URL: from today (stays not over yet). An empty "du": no lower bound.
  const raw = {
    source: one(sp.source),
    bien: listings.some((l) => l.id === one(sp.bien)) ? one(sp.bien) : "",
    du: sp.du === undefined ? isoDay(today) : parseDay(one(sp.du)) ? one(sp.du) : "",
    au: parseDay(one(sp.au)) ? one(sp.au) : "",
    statut: one(sp.statut),
  };
  const filters: StaffBookingFilters = {
    source: pick(SOURCE, raw.source),
    listingId: raw.bien || undefined,
    from: parseDay(raw.du) ?? undefined,
    to: parseDay(raw.au) ?? undefined,
    status: pick(STATUS, raw.statut) ?? "CONFIRMED",
    page: Math.min(1000, Math.max(1, Number.parseInt(one(sp.page), 10) || 1)),
  };
  const showAmounts = canSeeBookingAmounts(user.role);
  const { items, total, page, pageCount } = await listStaffBookings(organizationId, filters, showAmounts, scope);
  const pageHref = (p: number) => `/admin/reservations?${new URLSearchParams({ ...raw, page: String(p) })}`;
  const field = "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 outline-none focus:border-ink focus:ring-1 focus:ring-ink";

  return (
    <AdminPage
      title={t.titles["Réservations"]}
      intro={l.intro}
      locale={locale}
    >
      <div className="mb-4 flex flex-wrap justify-end gap-2">
        <Link href="/admin/calendrier" className="inline-flex h-11 items-center gap-2 rounded-sm border border-ink px-5 font-semibold hover:bg-surface-2">
          <CalendarDays className="size-4" aria-hidden="true" />
          {l.calendar}
        </Link>
        {canWriteBookings(user.role) && (
          <Link href="/admin/reservations/nouvelle" className="inline-flex h-11 items-center gap-2 rounded-sm bg-brand px-5 font-semibold text-white hover:bg-brand-strong">
            <Plus className="size-4" aria-hidden="true" />
            {l.newEntry}
          </Link>
        )}
      </div>

      <form method="get" role="search" aria-label={l.filterLabel} className="grid gap-3 rounded-lg border border-line bg-white p-4 sm:grid-cols-2 lg:grid-cols-[1fr_2fr_1fr_1fr_1fr_auto] lg:items-end">
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{l.source}</span>
          <select name="source" defaultValue={raw.source} className={field}>
            <option value="">{l.allF}</option>
            {Object.entries(SOURCE).map(([k, s]) => (
              <option key={k} value={k}>
                {t.bookings.source[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{l.property}</span>
          <select name="bien" defaultValue={raw.bien} className={field}>
            <option value="">{l.allM}</option>
            {listings.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title} — {l.address}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{l.from}</span>
          <input type="date" name="du" defaultValue={raw.du} className={field} />
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{l.to}</span>
          <input type="date" name="au" defaultValue={raw.au} className={field} />
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{l.status}</span>
          <select name="statut" defaultValue={raw.statut || "confirmees"} className={field}>
            <option value="confirmees">{l.confirmed}</option>
            <option value="annulees">{l.cancelled}</option>
            <option value="toutes">{l.allF}</option>
          </select>
        </label>
        <button type="submit" className="h-11 rounded-sm bg-ink px-5 font-semibold text-white hover:bg-black">
          {l.filter}
        </button>
      </form>

      <p className="mt-4 text-ink-muted" data-testid="booking-count">
        {plural(l.count, total, locale)}
        {pageCount > 1 && fill(l.pageOf, { page, count: pageCount })}
      </p>

      {items.length === 0 ? (
        <p className="mt-3 rounded-lg border border-line bg-white p-5 text-ink-muted">{l.none}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white" data-testid="booking-rows">
          {items.map((b) => (
            <li key={b.id} className="p-3 md:px-4" data-source={b.source} data-status={b.status}>
              <div className="flex flex-col gap-1 md:flex-row md:items-start md:justify-between md:gap-4">
                <div className="min-w-0">
                  <Link href={`/admin/reservations/${b.id}`} className="font-semibold hover:underline">
                    {bookingTitle(b, { ownerBlock: t.bookings.ownerBlock, noName: t.common.guestNoName })}
                  </Link>
                  <p className="mt-0.5 truncate text-caption text-ink-muted">
                    {b.listingTitle} · {b.placeName}
                  </p>
                </div>
                <div className="shrink-0 md:text-end">
                  <p>
                    {day(b.checkIn, locale)} {locale === "ar" ? "←" : "→"} {day(b.checkOut, locale)} <span className="text-ink-muted">· {plural(t.common.nights, b.nights, locale)}</span>
                  </p>
                  {b.amounts && b.source !== "OWNER" && <p className="text-caption font-medium">{staffPrice(b.amounts.totalCents, locale)}</p>}
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-caption">
                <SourceBadge source={b.source} label={t.bookings.source[b.source]} />
                {b.externalRef && <span className="font-mono text-ink-muted">{b.externalRef}</span>}
                {b.guestPhone && <span className="text-ink-muted">{b.guestPhone}</span>}
                {b.status === "CANCELLED" && <span className="rounded-pill bg-[#fdecea] px-2.5 py-0.5 font-medium text-error">{t.bookings.status.CANCELLED}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}

      {pageCount > 1 && (
        <nav aria-label={l.pages} className="mt-4 flex items-center justify-between gap-3">
          {page > 1 ? (
            <Link href={pageHref(page - 1)} className="font-semibold underline underline-offset-2">
              {l.previous}
            </Link>
          ) : (
            <span />
          )}
          {page < pageCount && (
            <Link href={pageHref(page + 1)} className="font-semibold underline underline-offset-2">
              {l.next}
            </Link>
          )}
        </nav>
      )}
    </AdminPage>
  );
}
