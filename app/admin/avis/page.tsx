import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { DeleteReviewButton, PlatformReviewForm, ReplyForm, Stars } from "@/components/admin/reviews/ReviewForms";
import { isoDay } from "@/lib/admin/calendar";
import { todayInTimeZone } from "@/lib/dates";
import { fill, plural, staffDate, staffDateTime, staffMessages } from "@/lib/i18n/staff";
import { ID_RE } from "@/lib/ids";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { REVIEW_SOURCE_PARAM } from "@/lib/reviews/labels";
import { listReviews, reviewPageContext } from "@/lib/server/admin/reviews";
import { aiAvailability } from "@/lib/server/ai/settings";
import { requireAdminPage } from "@/lib/server/authz";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Avis");

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

/**
 * Avis (Lot 9b, associés): every review of the organization — the site's, the guests' from their guide after the
 * departure, the platforms' typed in by hand — with the team's reply (from a template, edited and validated by hand;
 * the AI draft when the organization turned it on, Lot 13). Platform reviews can't be read automatically (no API before V3).
 */
export default function Page({ searchParams }: PageProps<"/admin/avis">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Search> }) {
  const access = await requireAdminPage("/admin/avis");
  const sp = await searchParams;
  const sourceParam = Object.hasOwn(REVIEW_SOURCE_PARAM, one(sp.source)) ? one(sp.source) : "";
  const bien = ID_RE.test(one(sp.bien)) ? one(sp.bien) : "";
  const toAnswer = one(sp.statut) === "a-repondre";
  const { listings, organizationName } = await reviewPageContext(access);
  const ai = await aiAvailability(access.organizationId, "reviewReply");
  const locale = access.user.locale ?? "fr";
  const st = staffMessages(locale);
  const x = st.reviews;
  const day = (d: Date) => staffDate(new Date(`${isoDay(d)}T00:00:00Z`), locale);
  const aiReason = ai.ok ? null : { NOT_CONFIGURED: x.aiNotConfigured, NOTICE: x.aiNotice, OFF: x.aiOff }[ai.reason];
  const aiNotConfigured = !ai.ok && ai.reason === "NOT_CONFIGURED";
  const listingId = listings.some((l) => l.id === bien) ? bien : undefined;
  const { items, truncated } = await listReviews(access, { source: sourceParam ? REVIEW_SOURCE_PARAM[sourceParam] : undefined, listingId, toAnswer });
  const field = "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 outline-none focus:border-ink focus:ring-1 focus:ring-ink";
  const today = isoDay(todayInTimeZone(MARRAKECH_TIMEZONE));

  return (
    <AdminPage title={st.titles["Avis"]} intro={x.intro} locale={locale}>
      <div className="space-y-8">
        <form method="get" role="search" aria-label={x.filterLabel} className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-white p-4">
          <label className="block min-w-44 flex-1 sm:flex-none">
            <span className="mb-1 block text-micro font-medium">{x.sourceLabel}</span>
            <select name="source" defaultValue={sourceParam} className={field}>
              <option value="">{x.allF}</option>
              {Object.entries(REVIEW_SOURCE_PARAM).map(([k, s]) => (
                <option key={k} value={k}>
                  {x.source[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="block min-w-56 flex-1 sm:flex-none">
            <span className="mb-1 block text-micro font-medium">{x.listing}</span>
            <select name="bien" defaultValue={listingId ?? ""} className={field}>
              <option value="">{x.allM}</option>
              {listings.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                </option>
              ))}
            </select>
          </label>
          <label className="block min-w-44 flex-1 sm:flex-none">
            <span className="mb-1 block text-micro font-medium">{x.answer}</span>
            <select name="statut" defaultValue={toAnswer ? "a-repondre" : ""} className={field}>
              <option value="">{x.allReviews}</option>
              <option value="a-repondre">{x.unanswered}</option>
            </select>
          </label>
          <button type="submit" className="h-11 rounded-sm bg-ink px-5 font-semibold text-white hover:bg-black">
            {x.filter}
          </button>
        </form>

        <section aria-labelledby="list-title" className="space-y-3">
          <h2 id="list-title" className="text-title-m font-semibold">
            {plural(x.count, items.length, locale)}
            {truncated && x.latest}
          </h2>
          {items.length === 0 ? (
            <p className="text-ink-muted" data-testid="reviews-none">
              {x.none}
            </p>
          ) : (
            <ul className="space-y-4" data-testid="review-list">
              {items.map((r) => (
                <li key={r.id} className="rounded-lg border border-line bg-white p-4 md:p-6" data-testid="review-item" data-source={r.source}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex flex-wrap items-center gap-2">
                      <Stars rating={r.rating} label={fill(x.forms.stars, { rating: r.rating })} />
                      <span className="rounded-pill bg-surface-3 px-2.5 py-0.5 text-caption font-semibold">{x.source[r.source]}</span>
                      <span className="font-semibold">{r.listing.title}</span>
                    </p>
                    <p className="text-caption text-ink-muted">
                      {day(r.createdAt)}
                      {r.authorName && ` · ${r.authorName}`}
                      {r.booking && (
                        <>
                          {" · "}
                          <Link href={`/admin/reservations/${r.booking.id}`} className="underline underline-offset-2">
                            {fill(x.stay, { from: day(r.booking.checkIn), to: day(r.booking.checkOut) })}
                          </Link>
                        </>
                      )}
                    </p>
                  </div>
                  {r.body ? <p className="mt-3 whitespace-pre-line">{r.body}</p> : <p className="mt-3 text-ink-muted">{x.noComment}</p>}
                  {r.reply && (
                    <div className="mt-3 rounded-md bg-surface-2 p-3" data-testid="review-reply">
                      <p className="text-caption font-semibold">
                        {x.teamReply}
                        {r.repliedAt && ` · ${staffDateTime(r.repliedAt, locale)}`}
                      </p>
                      <p className="mt-1 whitespace-pre-line">{r.reply}</p>
                      {r.typed && <p className="mt-1 text-caption text-ink-muted">{x.copyToPlatform}</p>}
                      {r.source === "GUIDE" && <p className="mt-1 text-caption text-ink-muted">{x.guestSees}</p>}
                    </div>
                  )}
                  <details className="mt-3">
                    <summary className="cursor-pointer font-semibold">{r.reply ? x.editReply : x.reply}</summary>
                    <div className="mt-3">
                      <ReplyForm
                        reviewId={r.id}
                        rating={r.rating}
                        locale={r.locale}
                        reply={r.reply}
                        values={{ prenom: r.firstName, logement: r.listing.title, organisation: organizationName }}
                        ai={aiReason}
                        aiNotConfigured={aiNotConfigured}
                        t={x.forms}
                        templateLabels={x.templates}
                        editLabel={x.editReply}
                      />
                    </div>
                  </details>
                  {r.typed && (
                    <div className="mt-3">
                      <DeleteReviewButton reviewId={r.id} t={x.forms} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="add-title" className="space-y-3">
          <h2 id="add-title" className="text-title-m font-semibold">
            {x.addTitle}
          </h2>
          <p className="text-ink-muted">{x.addHelp}</p>
          <PlatformReviewForm listings={listings} today={today} t={x.forms} sources={x.source} />
        </section>
      </div>
    </AdminPage>
  );
}
