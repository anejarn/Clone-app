import { AlertTriangle, Download, FileText, Receipt } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { CheckinStatusBadge } from "@/components/admin/declarations/CheckinCard";
import { DeclareButton } from "@/components/admin/declarations/StayActions";
import { isoDay } from "@/lib/admin/calendar";
import { countryName } from "@/lib/declarations/countries";
import { declarationQueryString, parseDeclarationQuery } from "@/lib/declarations/filters";
import { travelerName } from "@/lib/declarations/traveler-form";
import { fill, staffMessages } from "@/lib/i18n/staff";
import { isolate } from "@/lib/i18n/staff/text";
import { entryListings } from "@/lib/server/admin/bookings";
import { requireAdminPage } from "@/lib/server/authz";
import { checkinStatuses, checkinsToReview } from "@/lib/server/checkin/team";
import { capturesToday, searchDeclarations, undeclaredArrivals } from "@/lib/server/declarations/travelers";
import { AppError } from "@/lib/server/errors";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Déclarations");

const jjmmaaaa = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const input = "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink";

/**
 * Déclarations (ADMIN): the travellers of the arrivals in a period (decrypted, every display audited), the stays of
 * yesterday and today not declared yet, the exports for the police declaration (CSV, printable fiches) and the
 * « déclaré » mark. The DGSN format is still to be validated.
 */
export default function Page({ searchParams }: PageProps<"/admin/declarations">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requireAdminPage("/admin/declarations");
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale);
  const d = t.declarations;
  const day = (iso: string) => isolate(jjmmaaaa(iso), locale);
  const noName = t.common.guestNoName;
  const today = capturesToday();
  const q = parseDeclarationQuery(await searchParams, today);
  const [homes, undeclared, toReview, result] = await Promise.all([
    entryListings(access.organizationId),
    undeclaredArrivals(access.organizationId, today, 200),
    checkinsToReview(access.organizationId, today, 100),
    searchDeclarations(access, q).then(
      (stays) => ({ stays, error: null as string | null }),
      (e) => {
        if (e instanceof AppError) return { stays: [], error: e.message };
        throw e;
      },
    ),
  ]);
  const qs = declarationQueryString(q);
  const count = result.stays.reduce((s, x) => s + x.travelers.length, 0);
  const pendingCount = result.stays.reduce((s, x) => s + x.travelers.filter((tr) => tr.pendingReview).length, 0);
  const statuses = await checkinStatuses(access.organizationId, result.stays.map((s) => s.bookingId));

  return (
    <AdminPage title={t.titles["Déclarations"]} intro={d.intro} locale={locale}>
      <div className="space-y-6">
        <p role="note" className="flex items-start gap-2 rounded-lg border-2 border-error bg-white p-4 font-medium text-error" data-testid="format-warning">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          {d.formatWarning}
        </p>

        <section className={`rounded-lg border bg-white ${undeclared.count ? "border-2 border-error" : "border-line"}`} aria-labelledby="undeclared-title" data-testid="undeclared-arrivals">
          <h2 id="undeclared-title" className={`border-b border-line px-5 py-4 text-title-s font-semibold ${undeclared.count ? "text-error" : ""}`}>
            {fill(d.undeclared, { n: undeclared.count })}
          </h2>
          {undeclared.items.length === 0 ? (
            <p className="px-5 py-4 text-ink-muted">{d.allDeclared}</p>
          ) : (
            <ul className="divide-y divide-line">
              {undeclared.items.map((u) => (
                <li key={u.bookingId} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between" data-testid="undeclared-row" data-booking={u.bookingId}>
                  <div className="min-w-0">
                    <Link href={`/admin/declarations/${u.bookingId}`} className="font-semibold hover:underline">
                      {u.guestName ?? noName}
                    </Link>
                    <p className="truncate text-caption text-ink-muted">
                      {u.listingTitle} · {fill(d.arrivalOn, { date: day(u.checkIn) })} · {u.travelers ? fill(d.fichesUndeclared, { n: u.travelers }) : d.noFiche}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={`rounded-lg border bg-white ${toReview.count ? "border-2 border-[#8a4b00]" : "border-line"}`} aria-labelledby="checkins-title" data-testid="checkins-to-review">
          <h2 id="checkins-title" className="border-b border-line px-5 py-4 text-title-s font-semibold">
            {fill(d.toReview, { n: toReview.count })}
          </h2>
          {toReview.items.length === 0 ? (
            <p className="px-5 py-4 text-ink-muted">{d.noneToReview}</p>
          ) : (
            <ul className="divide-y divide-line">
              {toReview.items.map((c) => (
                <li key={c.bookingId} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between" data-testid="checkin-review-row" data-booking={c.bookingId}>
                  <div className="min-w-0">
                    <Link href={`/admin/declarations/${c.bookingId}`} className="font-semibold hover:underline">
                      {c.guestName ?? noName}
                    </Link>
                    <p className="truncate text-caption text-ink-muted">
                      {c.listingTitle} · {fill(d.arrivalOn, { date: day(c.checkIn) })}
                      {c.arrivalTime && fill(d.around, { time: c.arrivalTime })} · {fill(d.receivedToCheck, { n: c.pendingFiches })}
                    </p>
                  </div>
                  <CheckinStatusBadge status={c.status} t={d.checkin.status} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <form method="get" className="grid grid-cols-1 gap-3 rounded-lg border border-line bg-white p-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end" aria-label={d.filterLabel}>
          <div>
            <label htmlFor="du" className="mb-1 block text-micro font-medium">
              {d.arrivalsFrom}
            </label>
            <input id="du" name="du" type="date" defaultValue={isoDay(q.from)} className={input} />
          </div>
          <div>
            <label htmlFor="au" className="mb-1 block text-micro font-medium">
              {d.to}
            </label>
            <input id="au" name="au" type="date" defaultValue={isoDay(q.to)} className={input} />
          </div>
          <div>
            <label htmlFor="bien" className="mb-1 block text-micro font-medium">
              {d.property}
            </label>
            <select id="bien" name="bien" defaultValue={q.listingId ?? ""} className={input}>
              <option value="">{d.allProperties}</option>
              {homes.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="q" className="mb-1 block text-micro font-medium">
              {d.search}
            </label>
            <input id="q" name="q" type="search" defaultValue={q.q ?? ""} maxLength={80} className={input} />
          </div>
          <div className="flex flex-col gap-2">
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" name="nondeclares" value="1" defaultChecked={q.undeclaredOnly} className="size-5 accent-brand" />
              {d.undeclaredOnly}
            </label>
            <button type="submit" className="h-11 rounded-sm bg-ink px-4 font-semibold text-white hover:bg-black">
              {d.show}
            </button>
          </div>
        </form>

        <div className="flex flex-wrap gap-3">
          <a href={`/api/admin/declarations/export?${declarationQueryString(q, { format: "csv" })}`} className="inline-flex h-11 items-center gap-2 rounded-sm border border-ink bg-white px-4 font-semibold hover:bg-surface-2" data-testid="export-csv">
            <Download className="size-4" aria-hidden="true" />
            {d.exportCsv}
          </a>
          <a href={`/api/admin/declarations/export?${declarationQueryString(q, { format: "fiches" })}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center gap-2 rounded-sm border border-ink bg-white px-4 font-semibold hover:bg-surface-2">
            <FileText className="size-4" aria-hidden="true" />
            {d.printFiches}
          </a>
          <Link href="/admin/declarations/taxe" className="inline-flex h-11 items-center gap-2 rounded-sm border border-ink bg-white px-4 font-semibold hover:bg-surface-2">
            <Receipt className="size-4" aria-hidden="true" />
            {d.monthlyTax}
          </Link>
        </div>
        <p className="text-caption text-ink-muted">
          {fill(d.exportNote, { pending: pendingCount ? fill(d.pendingInPeriod, { n: pendingCount }) : "" })}
        </p>

        <section aria-labelledby="list-title">
          <h2 id="list-title" className="mb-3 text-title-s font-semibold">
            {fill(d.listTitle, { from: day(isoDay(q.from)), to: day(isoDay(q.to)), n: count })}
          </h2>
          {result.error && (
            <p role="alert" className="mb-3 rounded-sm border border-error bg-[#fdecea] p-3 text-error">
              {result.error}
            </p>
          )}
          {result.stays.length === 0 ? (
            <p className="rounded-lg border border-line bg-white p-5 text-ink-muted">{d.noneForCriteria}</p>
          ) : (
            <ul className="space-y-3" data-testid="declaration-stays" data-query={qs}>
              {result.stays.map((s) => {
                const allDeclared = s.travelers.every((tr) => tr.declaredAt);
                return (
                  <li key={s.bookingId} className="rounded-lg border border-line bg-white p-4" data-testid="declaration-stay" data-booking={s.bookingId}>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <Link href={`/admin/declarations/${s.bookingId}`} className="font-semibold hover:underline">
                          {s.guestName ?? noName} · {s.listingTitle}
                        </Link>
                        <p className="text-caption text-ink-muted">
                          <span className="me-1.5 align-middle">
                            <CheckinStatusBadge status={statuses.get(s.bookingId) ?? "NOT_STARTED"} t={d.checkin.status} />
                          </span>
                          {fill(d.stay, { from: day(s.checkIn), to: day(s.checkOut) })} · {fill(d.adults, { n: s.adults })}
                          {s.children + s.infants ? fill(d.minors, { n: s.children + s.infants }) : ""}
                        </p>
                      </div>
                      <DeclareButton bookingId={s.bookingId} declared={allDeclared} t={d.buttons} />
                    </div>
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full min-w-[520px] text-body">
                        <thead>
                          <tr className="text-start text-caption text-ink-muted">
                            <th className="py-1 font-medium">{d.guest}</th>
                            <th className="py-1 font-medium">{d.nationality}</th>
                            <th className="py-1 font-medium">{d.document}</th>
                            <th className="py-1 font-medium">{d.declared}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {s.travelers.map((tr) => (
                            <tr key={tr.id} className="border-t border-line-soft" data-testid="declaration-traveler">
                              <td className="py-1.5">
                                {travelerName(tr.identity)}
                                {tr.isMinor && <span className="ms-1 text-caption text-ink-muted">{d.minor}</span>}
                                {tr.pendingReview && <span className="ms-1 text-caption font-semibold text-[#8a4b00]">{d.pendingOnline}</span>}
                              </td>
                              <td className="py-1.5">{countryName(tr.identity.nationality, locale)}</td>
                              <td className="py-1.5">{tr.identity.documentType ? `${d.docType[tr.identity.documentType]} ${tr.identity.documentNumber}` : "—"}</td>
                              <td className="py-1.5">{tr.declaredAt ? day(tr.declaredAt) : <span className="font-medium text-error">{d.no}</span>}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </AdminPage>
  );
}
