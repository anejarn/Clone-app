import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { JournalList } from "@/components/revenue/JournalList";
import { SuggestionsForm } from "@/components/revenue/SuggestionsForm";
import { staffComputedText } from "@/lib/i18n/staff/computed";
import { fill, plural, staffMad, staffMessages, staffNumber, type StaffLocale } from "@/lib/i18n/staff";
import { isolate } from "@/lib/i18n/staff/text";
import { bpsToPercent, centimesToDirhams } from "@/lib/money";
import { isoNight } from "@/lib/pricing";
import { DEFAULT_DAILY_CAP_BPS } from "@/lib/revenue";
import { staffToday } from "@/lib/server/admin/bookings";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { changeHistory, homeReport, pendingSuggestions } from "@/lib/server/revenue/views";
import { ID_RE } from "@/lib/server/schemas";
import { decideSuggestionsAction, refreshSuggestionsAction, removeRevenueHomeAction, saveRevenueHomeAction } from "../actions";
import { setExternalPricingAction, setManualPricesAction } from "../dynamic-actions";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Revenus du logement");

const INTL: Record<StaffLocale, string> = { fr: "fr-FR", ar: "ar-MA", en: "en-GB" };

/** A home's revenue management (Lot 12, associés): settings, suggestions to validate, history with undo, monthly report. */
export default function Page({ params }: PageProps<"/admin/revenus/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { organizationId, user } = await requireAdminPage("/admin/revenus");
  const locale = user.locale ?? "fr";
  const rv = staffMessages(locale).revenue;
  const dy = staffMessages(locale).dynamic;
  const x = rv.listing;
  const fr = (iso: string) => isolate(`${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`, locale);
  const formatMad = (c: number) => staffMad(c, locale);
  const pct = (bps: number) => staffNumber(`${bpsToPercent(bps)} %`, locale);
  const monthLabel = (m: string) => new Intl.DateTimeFormat(INTL[locale], { month: "short", year: "numeric", timeZone: "UTC", numberingSystem: "latn" }).format(new Date(`${m}-01T00:00:00Z`));
  const ratio = (bps: number | null) => (bps === null ? "—" : pct(Math.abs(bps)));
  const delta = (bps: number | null) => (bps === null ? "—" : isolate(`${bps > 0 ? "+" : bps < 0 ? "−" : ""}${pct(Math.abs(bps))}`, locale));
  const money = (c: number | null) => (c === null ? "—" : formatMad(c));
  const { id } = await params;
  if (!ID_RE.test(id)) notFound();
  const listing = await db.listing.findFirst({
    where: { id, organizationId, category: "HOME" },
    select: {
      id: true,
      title: true,
      priceCents: true,
      minNights: true,
      revenueListing: { select: { floorCents: true, ceilingCents: true, mode: true, maxDailyChangeBps: true, lastAutoRunOn: true, externalPricing: true } },
      organization: { select: { pricingToolName: true, pricingToolTokenHash: true } },
    },
  });
  if (!listing) notFound();
  const today = isoNight(staffToday());
  const managed = listing.revenueListing;
  const toolReady = !!listing.organization.pricingToolTokenHash;
  const [suggestions, history, report] = await Promise.all([pendingSuggestions(organizationId, id, today), changeHistory(organizationId, id, today), homeReport(organizationId, id, today)]);
  return (
    <AdminPage title={listing.title} intro={fill(x.intro, { price: formatMad(listing.priceCents), nights: plural(rv.nights, listing.minNights, locale) })} locale={locale}>
      <Link href="/admin/revenus" className="mb-4 inline-block font-medium underline underline-offset-2">
        {rv.back}
      </Link>
      <div className="grid gap-6 lg:grid-cols-[1fr_2fr]">
        <section aria-labelledby="settings" className="rounded-lg border border-line bg-white p-4 md:p-6">
          <h2 id="settings" className="text-title-s font-semibold">
            {x.settings}
          </h2>
          <ActionForm action={saveRevenueHomeAction.bind(null, id)} submit={managed ? x.save : x.activate} className="mt-3 space-y-3" testId="revenue-home-form">
            <label className="block">
              <span className={labelClass}>{x.floor}</span>
              <input name="floor" required inputMode="decimal" defaultValue={centimesToDirhams(managed?.floorCents ?? Math.max(100, Math.round(listing.priceCents * 0.7)))} className={fieldClass} />
            </label>
            <label className="block">
              <span className={labelClass}>{x.ceiling}</span>
              <input name="ceiling" required inputMode="decimal" defaultValue={centimesToDirhams(managed?.ceilingCents ?? listing.priceCents * 2)} className={fieldClass} />
            </label>
            <label className="block">
              <span className={labelClass}>{x.mode}</span>
              <select name="mode" defaultValue={managed?.mode ?? "SUGGEST"} className={fieldClass}>
                <option value="SUGGEST">{x.suggest}</option>
                <option value="AUTO">{x.auto}</option>
              </select>
            </label>
            <label className="block">
              <span className={labelClass}>{x.cap}</span>
              <input name="cap" required inputMode="decimal" defaultValue={bpsToPercent(managed?.maxDailyChangeBps ?? DEFAULT_DAILY_CAP_BPS)} className={fieldClass} />
            </label>
          </ActionForm>
          {managed && (
            <>
              {managed.lastAutoRunOn && <p className="mt-3 text-caption text-ink-muted">{fill(x.lastRun, { date: fr(isoNight(managed.lastAutoRunOn)) })}</p>}
              <ActionForm action={refreshSuggestionsAction.bind(null, id)} submit={x.refresh} variant="outline" className="mt-4 space-y-2" testId="refresh-home" />
              <ActionForm action={removeRevenueHomeAction.bind(null, id)} submit={x.remove} variant="link" className="mt-4 space-y-2" confirmText={x.confirmRemove} />
              <div className="mt-4 border-t border-line pt-4">
                <p className="font-medium">{dy.external.label}</p>
                <p className="mt-1 text-caption text-ink-muted">{dy.external.help}</p>
                {!toolReady && !managed.externalPricing ? (
                  <p className="mt-2 text-caption text-ink-muted">{dy.external.needTool}</p>
                ) : (
                  <ActionForm
                    action={setExternalPricingAction.bind(null, id, !managed.externalPricing)}
                    submit={managed.externalPricing ? dy.tool.take : dy.tool.give}
                    variant="outline"
                    className="mt-2 space-y-2"
                    testId="external-pricing"
                  />
                )}
              </div>
            </>
          )}
        </section>

        <section aria-labelledby="suggestions" className="rounded-lg border border-line bg-white p-4 md:p-6">
          <h2 id="suggestions" className="text-title-s font-semibold">
            {x.suggestions}
          </h2>
          <div className="mt-3">
            {!managed ? (
              <p className="text-ink-muted">{x.needBounds}</p>
            ) : managed.externalPricing ? (
              <p className="text-ink-muted" data-testid="external-on">
                {fill(dy.external.on, { name: listing.organization.pricingToolName || dy.links.tool })}
              </p>
            ) : managed.mode === "AUTO" ? (
              <p className="text-ink-muted">{fill(x.autoMode, { rate: staffNumber(bpsToPercent(managed.maxDailyChangeBps), locale) })}</p>
            ) : (
              <SuggestionsForm action={decideSuggestionsAction.bind(null, id)} rows={suggestions.map((r) => ({ ...r, reasons: r.reasons.map((x) => ({ ...x, label: staffComputedText(x.label, locale) })) }))} t={rv.suggestions} nights={rv.nights} locale={locale} />
            )}
          </div>
        </section>
      </div>

      <section aria-labelledby="manual" className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="manual" className="text-title-s font-semibold">
          {dy.manual.title}
        </h2>
        <p className="mt-1 text-caption text-ink-muted">{dy.manual.help}</p>
        <ActionForm action={setManualPricesAction.bind(null, id)} submit={dy.manual.submit} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end" testId="manual-prices">
          <label className="block">
            <span className={labelClass}>{dy.manual.from}</span>
            <input type="date" name="from" required min={today} defaultValue={today} className={fieldClass} />
          </label>
          <label className="block">
            <span className={labelClass}>{dy.manual.to}</span>
            <input type="date" name="to" required min={today} defaultValue={today} className={fieldClass} />
          </label>
          <label className="block">
            <span className={labelClass}>{dy.manual.price}</span>
            <input name="price" required inputMode="decimal" defaultValue={centimesToDirhams(listing.priceCents)} className={fieldClass} />
          </label>
          <label className="block">
            <span className={labelClass}>{dy.manual.minNights}</span>
            <input name="minNights" inputMode="numeric" className={fieldClass} />
          </label>
          <label className="block lg:col-span-1">
            <span className={labelClass}>{dy.manual.reason}</span>
            <input name="reason" required maxLength={500} className={fieldClass} />
          </label>
        </ActionForm>
      </section>

      <section aria-labelledby="history" className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="history" className="text-title-s font-semibold">
          {x.history}
        </h2>
        <JournalList batches={history} t={dy.journal} locale={locale} showListing={false} />
        <Link href={`/admin/revenus/journal?logement=${id}`} className="mt-3 inline-block font-medium underline underline-offset-2">
          {dy.journal.seeAll}
        </Link>
      </section>

      <section aria-labelledby="report" className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="report" className="text-title-s font-semibold">
          {x.report}
        </h2>
        <p className="mt-1 text-caption text-ink-muted">{x.reportHelp}</p>
        {/* Scrolls sideways on a phone: focusable so the keyboard can scroll it too. */}
        <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label={x.reportScroll}>
          <table className="w-full min-w-[760px] text-body" data-testid="revenue-report">
            <thead>
              <tr className="border-b border-line text-start text-caption text-ink-muted">
                <th className="py-2 pe-3 text-start font-medium">{x.month}</th>
                <th className="py-2 pe-3 text-start font-medium">{x.occupancy}</th>
                <th className="py-2 pe-3 text-start font-medium">ADR</th>
                <th className="py-2 pe-3 text-start font-medium">RevPAR</th>
                <th className="py-2 pe-3 text-start font-medium">{x.vsPrevious}</th>
                <th className="py-2 pe-3 text-start font-medium">{x.vsLastYear}</th>
                <th className="py-2 text-start font-medium">{x.accepted}</th>
              </tr>
            </thead>
            <tbody>
              {[...report].reverse().map((r) => (
                <tr key={r.month} className="border-b border-line last:border-0" data-testid="report-row" data-month={r.month}>
                  <td className="py-2 pe-3">{monthLabel(r.month)}</td>
                  <td className="py-2 pe-3">{ratio(r.occupancyBps)}</td>
                  <td className="py-2 pe-3">{money(r.adrCents)}</td>
                  <td className="py-2 pe-3 font-semibold">{money(r.revparCents)}</td>
                  <td className="py-2 pe-3">{delta(r.revparVsPreviousBps)}</td>
                  <td className="py-2 pe-3">{r.revparLastYearCents === null ? "—" : `${delta(r.revparVsLastYearBps)} (${formatMad(r.revparLastYearCents)})`}</td>
                  <td className="py-2">
                    {fill(x.acceptedCounts, { manual: r.accepted.accepted, auto: r.accepted.automatic })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </AdminPage>
  );
}
