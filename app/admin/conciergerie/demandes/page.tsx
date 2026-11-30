import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { RequestStatusBadge } from "@/components/admin/concierge/RequestStatusBadge";
import { REQUEST_STATUS_PARAM, SERVICE_CATEGORY_PARAM } from "@/lib/concierge/catalog";
import { fill, plural, staffDate, staffMad, staffMessages } from "@/lib/i18n/staff";
import { isolate } from "@/lib/i18n/staff/text";
import { formatTimeOfDay } from "@/lib/operations/schedule";
import { requireAdminPage } from "@/lib/server/authz";
import { listRequests } from "@/lib/server/concierge/requests";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Demandes de services");

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

/** Guests' service requests from the welcome guide (associés): to send to the partner, follow and record as paid. */
export default function Page({ searchParams }: PageProps<"/admin/conciergerie/demandes">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Search> }) {
  const access = await requireAdminPage("/admin/conciergerie/demandes");
  const sp = await searchParams;
  const locale = access.user.locale ?? "fr";
  const st = staffMessages(locale);
  const c = st.concierge;
  const x = c.requests;
  const day = (iso: string) => staffDate(new Date(`${iso}T00:00:00Z`), locale);
  const formatMad = (n: number) => staffMad(n, locale);
  const statut = one(sp.statut) === "toutes" || Object.hasOwn(REQUEST_STATUS_PARAM, one(sp.statut)) ? one(sp.statut) : "";
  const categorie = Object.hasOwn(SERVICE_CATEGORY_PARAM, one(sp.categorie)) ? one(sp.categorie) : "";
  const { items, truncated } = await listRequests(access, {
    status: statut === "toutes" ? "ALL" : statut ? REQUEST_STATUS_PARAM[statut] : "OPEN_ANY",
    category: categorie ? SERVICE_CATEGORY_PARAM[categorie] : undefined,
  });
  const field = "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 outline-none focus:border-ink focus:ring-1 focus:ring-ink";

  return (
    <AdminPage title={st.titles["Demandes de services"]} intro={x.intro} locale={locale}>
      <form method="get" role="search" aria-label={x.filterLabel} className="grid gap-3 rounded-lg border border-line bg-white p-4 sm:grid-cols-[2fr_2fr_auto] sm:items-end">
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{x.status}</span>
          <select name="statut" defaultValue={statut} className={field}>
            <option value="">{x.open}</option>
            {Object.entries(REQUEST_STATUS_PARAM).map(([k, s]) => (
              <option key={k} value={k}>
                {c.requestStatus[s]}
              </option>
            ))}
            <option value="toutes">{x.all}</option>
          </select>
        </label>
        <label className="block">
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

      <p className="mt-4 text-ink-muted" data-testid="request-count">
        {plural(x.count, items.length, locale)}
        {truncated && x.truncated}
      </p>
      {items.length === 0 ? (
        <p className="mt-3 rounded-lg border border-line bg-white p-5 text-ink-muted">{x.none}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
          {items.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 p-3 md:flex-row md:items-start md:justify-between md:px-4" data-testid="request-row" data-status={r.status}>
              <div className="min-w-0">
                <Link href={`/admin/conciergerie/demandes/${r.id}`} className="font-semibold hover:underline">
                  {r.title} · {fill(x.when, { date: day(r.serviceDate), time: isolate(formatTimeOfDay(r.startMinutes), locale) })}
                </Link>
                <p className="truncate text-caption text-ink-muted">
                  {fill(x.ref, { ref: isolate(r.reference, locale) })} · {r.booking.guestName ?? st.common.guest} · {r.booking.listing.title} · {r.partner.name} · {plural(x.persons, r.persons, locale)}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <RequestStatusBadge status={r.status} label={c.requestStatus[r.status]} />
                  {r.paidAt && <span className="rounded-pill bg-[#e6f4e7] px-2.5 py-0.5 text-micro font-semibold text-[#0b5e0f]">{fill(x.paid, { method: c.payment[r.paymentMethod!] })}</span>}
                </div>
              </div>
              <dl className="grid shrink-0 grid-cols-2 gap-x-4 text-caption md:text-end">
                <div>
                  <dt className="text-ink-muted">{x.sale}</dt>
                  <dd className="font-semibold tabular-nums">{r.saleTotalCents === null ? x.quote : formatMad(r.saleTotalCents)}</dd>
                </div>
                <div>
                  <dt className="text-ink-muted">{x.margin}</dt>
                  <dd className="tabular-nums">{r.marginCents === null ? "—" : formatMad(r.marginCents)}</dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      )}
    </AdminPage>
  );
}
