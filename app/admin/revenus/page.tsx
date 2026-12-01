import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, plural, staffMad, staffMessages, staffNumber } from "@/lib/i18n/staff";
import { bpsToPercent } from "@/lib/money";
import { bpsToSignedPercent } from "@/lib/revenue/form";
import { requireAdminPage } from "@/lib/server/authz";
import { revenueParams } from "@/lib/server/revenue/plan";
import { revenueHomes } from "@/lib/server/revenue/views";
import { refreshSuggestionsAction, runAutoNowAction, saveRevenueParamsAction } from "./actions";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Revenus");

/**
 * Gestion des revenus (Lot 12, associés): every home with its base, floor and ceiling prices, its mode and its
 * suggestions to validate; recompute or apply the automatic mode now; the organization's parameters. A home's page:
 * /admin/revenus/<id>; the calendar of events: /admin/revenus/evenements.
 */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

const PERCENT_FIELDS = ["highOccupancyBps", "highOccupancyAdjBps", "lowOccupancyBps", "lowOccupancyAdjBps", "lastMinuteAdjBps", "farFutureAdjBps", "gapAdjBps"] as const;
const DAY_FIELDS = ["horizonDays", "occupancyWindowDays", "occupancyHorizonDays", "lastMinuteDays", "farFutureDays", "gapMaxNights"] as const;

async function Content() {
  const { organizationId, user } = await requireAdminPage("/admin/revenus");
  const locale = user.locale ?? "fr";
  const x = staffMessages(locale).revenue.home;
  const dy = staffMessages(locale).dynamic;
  const formatMad = (c: number) => staffMad(c, locale);
  const [homes, params] = await Promise.all([revenueHomes(organizationId), revenueParams(organizationId)]);
  const pending = homes.reduce((s, h) => s + h.pending, 0);
  return (
    <AdminPage title={x.title} intro={x.intro} locale={locale}>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start">
        <ActionForm action={refreshSuggestionsAction.bind(null, "")} submit={x.refresh} className="space-y-2" testId="refresh-all" />
        <ActionForm action={runAutoNowAction} submit={x.autoNow} variant="outline" className="space-y-2" testId="auto-now" />
        <Link href="/admin/revenus/evenements" className="inline-flex h-9 items-center justify-center rounded-sm border border-ink px-4 font-semibold hover:bg-surface-2">
          {x.events}
        </Link>
        <Link href="/admin/revenus/journal" className="inline-flex h-9 items-center justify-center rounded-sm border border-ink px-4 font-semibold hover:bg-surface-2">
          {dy.links.journal}
        </Link>
        <Link href="/admin/revenus/marche" className="inline-flex h-9 items-center justify-center rounded-sm border border-ink px-4 font-semibold hover:bg-surface-2">
          {dy.links.market}
        </Link>
        <Link href="/admin/revenus/outil-externe" className="inline-flex h-9 items-center justify-center rounded-sm border border-ink px-4 font-semibold hover:bg-surface-2">
          {dy.links.tool}
        </Link>
      </div>

      <section aria-labelledby="homes" className="rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="homes" className="text-title-s font-semibold">
          {x.homes}
        </h2>
        <p className="mt-1 text-ink-muted" data-testid="pending-total">
          {plural(x.pending, pending, locale)}
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-body" data-testid="revenue-homes">
            <thead>
              <tr className="border-b border-line text-start text-caption text-ink-muted">
                <th className="py-2 pe-3 text-start font-medium">{x.listing}</th>
                <th className="py-2 pe-3 text-start font-medium">{x.base}</th>
                <th className="py-2 pe-3 text-start font-medium">{x.bounds}</th>
                <th className="py-2 pe-3 text-start font-medium">{x.mode}</th>
                <th className="py-2 text-start font-medium">{x.toValidate}</th>
              </tr>
            </thead>
            <tbody>
              {homes.map((h) => (
                <tr key={h.id} className="border-b border-line last:border-0" data-testid="revenue-home" data-listing={h.id}>
                  <td className="py-2 pe-3">
                    <Link href={`/admin/revenus/${h.id}`} className="font-medium underline underline-offset-2">
                      {h.title}
                    </Link>
                  </td>
                  <td className="py-2 pe-3">{formatMad(h.priceCents)}</td>
                  <td className="py-2 pe-3">{h.managed ? `${formatMad(h.managed.floorCents)} – ${formatMad(h.managed.ceilingCents)}` : <span className="text-ink-muted">{x.toSetUp}</span>}</td>
                  <td className="py-2 pe-3">{h.managed ? (h.managed.mode === "AUTO" ? fill(x.auto, { rate: staffNumber(bpsToPercent(h.managed.maxDailyChangeBps), locale) }) : x.suggest) : "—"}</td>
                  <td className="py-2">{h.managed ? h.pending : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="params" className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="params" className="text-title-s font-semibold">
          {x.params}
        </h2>
        <p className="mt-1 text-caption text-ink-muted">{x.paramsHelp}</p>
        <ActionForm action={saveRevenueParamsAction} submit={x.saveParams} className="mt-4 space-y-4" testId="revenue-params">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {PERCENT_FIELDS.map((f) => (
              <label key={f} className="block">
                <span className={labelClass}>{x.fields[f]}</span>
                <input name={f} defaultValue={bpsToSignedPercent(params[f] as number)} inputMode="decimal" className={fieldClass} />
              </label>
            ))}
            {DAY_FIELDS.map((f) => (
              <label key={f} className="block">
                <span className={labelClass}>{x.fields[f]}</span>
                <input name={f} defaultValue={String(params[f])} inputMode="numeric" className={fieldClass} />
              </label>
            ))}
            <label className="block">
              <span className={labelClass}>{x.scope}</span>
              <select name="occupancyScope" defaultValue={params.occupancyScope} className={fieldClass}>
                <option value="HOME">{x.scopeHome}</option>
                <option value="ORGANIZATION">{x.scopeOrg}</option>
              </select>
            </label>
          </div>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="gapMinStay" defaultChecked={params.gapMinStay} className="size-5" />
            {x.gapMinStay}
          </label>
        </ActionForm>
      </section>
    </AdminPage>
  );
}
