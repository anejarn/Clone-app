import Link from "next/link";
import { SOURCE_LABEL } from "@/lib/admin/booking-sources";
import { formatBps as formatBpsFr, type ListingRow } from "@/lib/dashboard/metrics";
import { PERIOD_ERRORS, PERIOD_KEYS, MAX_PERIOD_DAYS } from "@/lib/dashboard/period";
import { REVIEW_SOURCE_LABEL } from "@/lib/reviews/labels";
import { formatRating } from "@/lib/format";
import { fill, plural, staffDate, staffMad, staffMessages, staffNumber, type StaffLocale } from "@/lib/i18n/staff";
import type { DashboardIndicators } from "@/lib/server/admin/dashboard";

/**
 * The associés' indicators on the dashboard (Lot 8b): period and home filters (a plain GET form, works without
 * JavaScript), the four headline figures, revenue by source, by home, and the reviews. Figures, not charts: every
 * value is text, in tables a screen reader reads row by row.
 */

const input = "h-11 rounded-sm border border-ink-faint bg-white px-3";
const th = "px-3 py-2 font-medium";
const num = "px-3 py-2 text-end tabular-nums";

export function Indicators({ data, locale = "fr" }: { data: DashboardIndicators; locale?: StaffLocale }) {
  const { period, metrics: m, reviews } = data;
  const t = staffMessages(locale).indicators;
  const common = staffMessages(locale).common;
  const formatMad = (c: number) => staffMad(c, locale);
  const money = (c: number | null) => (c === null ? "—" : formatMad(c));
  const formatBps = (bps: number | null) => staffNumber(formatBpsFr(bps), locale);
  const rating = (r: number) => staffNumber(formatRating(r), locale);
  const pl = (forms: { one: string; other: string }, n: number) => plural(forms, n, locale);
  const day = (iso: string) => staffDate(new Date(`${iso}T00:00:00Z`), locale);
  const periodText = period.from === period.to ? fill(t.oneDay, { date: day(period.from) }) : fill(t.range, { from: day(period.from), to: day(period.to) });
  const periodError =
    period.error === PERIOD_ERRORS.invalid ? t.errors.invalid : period.error === PERIOD_ERRORS.order ? t.errors.order : period.error ? fill(t.errors.tooLong, { n: MAX_PERIOD_DAYS }) : null;
  const home = data.listingId ? data.listings.find((l) => l.id === data.listingId)?.title : null;
  const tiles = [
    {
      label: t.occupancy,
      value: formatBps(m.occupancyBps),
      testId: "kpi-occupancy",
      note: fill(t.occupancyNote, { sold: pl(t.soldNights, m.soldNights), available: pl(t.availableNights, m.availableNights) }),
    },
    {
      label: t.adr,
      value: money(m.adrCents),
      testId: "kpi-adr",
      note: t.adrNote,
    },
    {
      label: t.revpar,
      value: money(m.revparCents),
      testId: "kpi-revpar",
      note: t.revparNote,
    },
    {
      label: t.revenue,
      value: formatMad(m.revenueCents),
      testId: "kpi-revenue",
      note: fill(t.revenueNote, { gross: formatMad(m.grossCents), fees: formatMad(m.platformFeeCents) }),
    },
  ];
  return (
    <section className="mb-8 space-y-6" aria-labelledby="indicators-title" data-testid="dashboard-indicators">
      <div>
        <h2 id="indicators-title" className="text-title font-semibold">
          {t.title}
        </h2>
        <p className="mt-1 text-ink-muted" data-testid="indicators-period">
          {t.period[period.key]}, {periodText} ({pl(common.nights, period.days)}) · {home ?? fill(t.allHomes, { n: m.homes })}
        </p>
      </div>

      <form method="get" className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-white p-4" aria-label={t.form}>
        <label className="text-micro font-medium">
          {t.periodLabel}
          <select name="periode" defaultValue={period.key} className={`${input} mt-1 block`}>
            {PERIOD_KEYS.map((k) => (
              <option key={k} value={k}>
                {t.period[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-micro font-medium">
          {t.from}
          <input type="date" name="du" defaultValue={period.from} className={`${input} mt-1 block`} />
        </label>
        <label className="text-micro font-medium">
          {t.to}
          <input type="date" name="au" defaultValue={period.to} className={`${input} mt-1 block`} />
        </label>
        <label className="text-micro font-medium">
          {t.home}
          <select name="bien" defaultValue={data.listingId ?? ""} className={`${input} mt-1 block max-w-64`}>
            <option value="">{t.homes}</option>
            {data.listings.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="h-11 rounded-sm bg-ink px-4 font-semibold text-white">
          {common.show}
        </button>
        <p className="basis-full text-caption text-ink-muted">{t.datesHint}</p>
      </form>
      {period.error && (
        <p role="alert" className="rounded-sm border border-error bg-white px-4 py-3 font-medium text-error" data-testid="period-error">
          {periodError} {t.showingMonth}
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
        {fill(t.notesAvailable, { capacity: pl(common.nights, m.capacityNights), owner: pl(t.blockedNights, m.ownerBlockedNights) })}
        {m.platformBlockedNights > 0 && fill(t.notesPlatform, { n: pl(t.blockedNights, m.platformBlockedNights) })}
        {t.notesRest}
        {m.nightsWithoutAmount > 0 && <strong className="font-semibold text-ink">{pl(t.noAmount, m.nightsWithoutAmount)}</strong>}
        {m.cancelledRetainedCents > 0 && fill(t.retained, { amount: formatMad(m.cancelledRetainedCents) })}
      </p>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section aria-labelledby="by-source-title">
          <h3 id="by-source-title" className="mb-3 text-title-s font-semibold">
            {t.bySource}
          </h3>
          <div className="overflow-x-auto rounded-lg border border-line bg-white" role="region" aria-labelledby="by-source-title" tabIndex={0}>
            <table className="w-full min-w-[560px] text-body" data-testid="revenue-by-source">
              <thead>
                <tr className="border-b border-line text-start text-caption text-ink-muted">
                  <th className={th}>{t.source}</th>
                  <th className={`${th} text-end`}>{t.sold}</th>
                  <th className={`${th} text-end`}>{t.lodging}</th>
                  <th className={`${th} text-end`}>{t.share}</th>
                  <th className={`${th} text-end`}>{t.averagePrice}</th>
                  <th className={`${th} text-end`}>{t.platformFees}</th>
                </tr>
              </thead>
              <tbody>
                {m.bySource.map((s) => (
                  <tr key={s.source} className="border-t border-line-soft" data-testid="source-row" data-source={s.source}>
                    <td className="px-3 py-2">{(t.sources as Record<string, string>)[s.source] ?? SOURCE_LABEL[s.source]}</td>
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
                  <td className="px-3 py-2">{common.total}</td>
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
            {t.reviews}
          </h3>
          <div className="rounded-lg border border-line bg-white p-5">
            {reviews.period.count === 0 ? (
              <p className="text-ink-muted" data-testid="reviews-empty">
                {t.noReviews}
              </p>
            ) : (
              <>
                <p className="text-display font-semibold" data-testid="reviews-average">
                  {rating(reviews.period.averageHundredths! / 100)} / 5
                </p>
                <p className="text-caption text-ink-muted">{pl(t.received, reviews.period.count)}</p>
                {reviews.bySource.length > 0 && (
                  <table className="mt-4 w-full max-w-sm text-body" data-testid="reviews-by-source">
                    <caption className="sr-only">{t.bySourceCaption}</caption>
                    <tbody>
                      {reviews.bySource.map((s) => (
                        <tr key={s.source}>
                          <th scope="row" className="py-1 text-start font-normal">
                            {(t.reviewSources as Record<string, string>)[s.source] ?? REVIEW_SOURCE_LABEL[s.source]}
                          </th>
                          <td className="py-1 text-end tabular-nums">{s.count}</td>
                          <td className="py-1 ps-3 text-end tabular-nums">{s.averageHundredths === null ? "—" : `${rating(s.averageHundredths / 100)} / 5`}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <table className="mt-4 w-full max-w-xs text-body">
                  <caption className="sr-only">{t.byRatingCaption}</caption>
                  <tbody>
                    {reviews.period.distribution.map((d) => (
                      <tr key={d.rating}>
                        <th scope="row" className="py-1 text-start font-normal">
                          {pl(t.stars, d.rating)}
                        </th>
                        <td className="py-1 text-end tabular-nums">{d.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            <p className="mt-4 text-caption text-ink-muted">
              {reviews.allTime.count === 0
                ? t.noReviewsEver
                : fill(pl(t.sinceOpening, reviews.allTime.count), { avg: rating(reviews.allTime.averageHundredths! / 100) })}{" "}
              {t.reviewsHint}
            </p>
            <p className="mt-2 text-caption">
              <Link href={reviews.toAnswer > 0 ? "/admin/avis?statut=a-repondre" : "/admin/avis"} className="font-semibold underline underline-offset-2" data-testid="reviews-to-answer">
                {reviews.toAnswer > 0 ? pl(t.toAnswer, reviews.toAnswer) : t.seeReviews}
              </Link>
            </p>
          </div>
        </section>
      </div>

      {!data.listingId && m.byListing.length > 1 && <ByListing rows={m.byListing} titles={new Map(data.listings.map((l) => [l.id, l.title]))} t={t} money={money} formatMad={formatMad} formatBps={formatBps} />}
    </section>
  );
}

type Fmt = (c: number) => string;

function ByListing({ rows, titles, t, money, formatMad, formatBps }: { rows: ListingRow[]; titles: Map<string, string>; t: ReturnType<typeof staffMessages>["indicators"]; money: (c: number | null) => string; formatMad: Fmt; formatBps: (b: number | null) => string }) {
  const sorted = [...rows].sort((a, b) => b.revenueCents - a.revenueCents || (titles.get(a.listingId) ?? "").localeCompare(titles.get(b.listingId) ?? "", "fr"));
  return (
    <section aria-labelledby="by-listing-title">
      <h3 id="by-listing-title" className="mb-3 text-title-s font-semibold">
        {t.byListing}
      </h3>
      <div className="overflow-x-auto rounded-lg border border-line bg-white" role="region" aria-labelledby="by-listing-title" tabIndex={0}>
        <table className="w-full min-w-[720px] text-body" data-testid="indicators-by-listing">
          <thead>
            <tr className="border-b border-line text-start text-caption text-ink-muted">
              <th className={th}>{t.home}</th>
              <th className={`${th} text-end`}>{t.occupancyCol}</th>
              <th className={`${th} text-end`}>{t.soldAvailable}</th>
              <th className={`${th} text-end`}>{t.ownerBlocked}</th>
              <th className={`${th} text-end`}>{t.lodging}</th>
              <th className={`${th} text-end`}>{t.averagePrice}</th>
              <th className={`${th} text-end`}>RevPAR</th>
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
