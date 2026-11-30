import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { addDays } from "@/lib/admin/calendar";
import { todayInTimeZone } from "@/lib/dates";
import { fill, staffDate, staffMad, staffMessages, staffNumber } from "@/lib/i18n/staff";
import { bpsToPercent, centimesToDirhams } from "@/lib/money";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { requireAdminPage } from "@/lib/server/authz";
import { pendingApprovals } from "@/lib/server/quality/approvals";
import { listMandates } from "@/lib/server/quality/mandates";
import { listPlans } from "@/lib/server/quality/maintenance";
import { latestScores } from "@/lib/server/quality/score";
import { qualitySettings } from "@/lib/server/quality/settings";
import { listStock } from "@/lib/server/quality/stocks";
import { computeScoresAction, drawSpotCheckAction, saveQualitySettingsAction } from "./actions";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Qualité");

/**
 * Qualité (Lot 11, associés): the alerts (scores in decline, consumables to restock, maintenance due, expenses waiting
 * for an owner, mandates terminated by their owner), the score of every home, the random spot-check, the mandates and
 * the organization's parameters. Each home's sheet: /admin/qualite/<id>.
 */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { organizationId, user } = await requireAdminPage("/admin/qualite");
  const locale = user.locale ?? "fr";
  const st = staffMessages(locale);
  const x = st.quality.home;
  const day = (iso: string) => staffDate(new Date(`${iso}T00:00:00Z`), locale);
  const formatMad = (c: number) => staffMad(c, locale);
  const today = todayInTimeZone(MARRAKECH_TIMEZONE);
  const [scores, settings, low, due, approvals, mandates] = await Promise.all([
    latestScores(organizationId),
    qualitySettings(organizationId),
    listStock(organizationId, { lowOnly: true }),
    listPlans(organizationId, { dueBefore: addDays(today, 30) }),
    pendingApprovals(organizationId),
    listMandates(organizationId),
  ]);
  const declining = scores.filter((s) => s.score !== null && (s.score < settings.qualityAlertBelow || (s.previous !== null && s.previous - s.score >= settings.qualityDropPoints)));
  const terminations = mandates.filter((m) => m.status === "TERMINATION_REQUESTED");
  return (
    <AdminPage title={x.title} intro={x.intro} locale={locale}>
      <section aria-labelledby="alerts" className="space-y-2 rounded-lg border border-line bg-white p-4 md:p-6" data-testid="quality-alerts">
        <h2 id="alerts" className="text-title-s font-semibold">
          {x.alerts}
        </h2>
        {declining.length + low.length + due.length + approvals.length + terminations.length === 0 ? (
          <p className="text-ink-muted">{x.noAlert}</p>
        ) : (
          <ul className="list-disc space-y-1 ps-5">
            {declining.map((s) => (
              <li key={`q-${s.listingId}`}>
                {x.score}
                <Link href={`/admin/qualite/${s.listingId}`} className="underline">
                  {s.listingTitle}
                </Link>
                {fill(x.scoreValue, { score: s.score ?? "–" })}
                {s.previous !== null && fill(x.before, { score: s.previous })}
              </li>
            ))}
            {low.map((i) => (
              <li key={`s-${i.id}`}>
                {fill(x.restock, { name: i.name, quantity: i.quantity, unit: i.unit, min: i.minQuantity, listing: i.listingTitle })}
              </li>
            ))}
            {due.map((p) => (
              <li key={`m-${p.id}`}>
                {fill(x.maintenance, { label: p.label, listing: p.listingTitle, date: day(p.nextDueOn) })}
                {p.openTaskId ? x.taskCreated : ""}
              </li>
            ))}
            {approvals.map((a) => (
              <li key={`a-${a.id}`}>
                {x.approval}
                <Link href={`/admin/finances/depenses/${a.id}`} className="underline">{a.description}</Link> ({formatMad(a.amountCents)}) — {a.listingTitle}
              </li>
            ))}
            {terminations.map((m) => (
              <li key={`t-${m.id}`}>
                {fill(x.terminated, { owner: m.ownerName })}
                <Link href={`/admin/qualite/${m.listingId}`} className="underline">
                  {m.listingTitle}
                </Link>
                {fill(x.endsOn, { date: day(m.terminationEffectiveOn!) })}
                {m.ownerKeepsListing ? x.ownerKeeps : x.removeListings}
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-3 pt-2">
          <ActionForm action={drawSpotCheckAction} submit={x.draw} variant="outline" label={x.drawLabel} className="space-y-2" />
          <ActionForm action={computeScoresAction} submit={x.compute} variant="outline" label={x.compute} className="space-y-2" />
        </div>
      </section>

      <section aria-labelledby="scores" className="mt-8">
        <h2 id="scores" className="mb-3 text-title-s font-semibold">
          {x.scores}
        </h2>
        <p className="mb-3 text-caption text-ink-muted">{x.scoresHelp}</p>
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full min-w-[640px] text-body" data-testid="quality-scores">
            <thead>
              <tr className="border-b border-line text-caption text-ink-muted">
                <th className="px-3 py-2 text-start font-medium">{x.listing}</th>
                <th className="px-3 py-2 text-end font-medium">{x.scoreCol}</th>
                <th className="px-3 py-2 text-end font-medium">{x.reviews}</th>
                <th className="px-3 py-2 text-end font-medium">{x.problems}</th>
                <th className="px-3 py-2 text-end font-medium">{x.cleaning}</th>
                <th className="px-3 py-2 text-end font-medium">{x.inspections}</th>
              </tr>
            </thead>
            <tbody>
              {scores.map((s) => (
                <tr key={s.listingId} className="border-t border-line-soft">
                  <td className="px-3 py-2">
                    <Link href={`/admin/qualite/${s.listingId}`} className="font-medium underline underline-offset-2">
                      {s.listingTitle}
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-end font-semibold">{s.score ?? "–"}</td>
                  {(["reviews", "problems", "cleaning", "inspections"] as const).map((k) => (
                    <td key={k} className="px-3 py-2 text-end">
                      {s.components?.[k] == null ? "–" : Math.round(s.components[k]!)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="mandates" className="mt-8">
        <h2 id="mandates" className="mb-3 text-title-s font-semibold">
          {x.mandates}
        </h2>
        {mandates.length === 0 ? (
          <p className="text-ink-muted">{x.noMandate}</p>
        ) : (
          <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="mandates">
            {mandates.map((m) => (
              <li key={m.id} className="p-3">
                <Link href={`/admin/qualite/${m.listingId}`} className="font-semibold underline underline-offset-2">
                  {m.listingTitle}
                </Link>{" "}
                · {m.ownerName} · {st.quality.mandateType[m.type]} · {staffNumber(`${bpsToPercent(m.commissionBps)} %`, locale)}
                {m.intro && fill(x.introTag, { rate: staffNumber(`${bpsToPercent(m.intro.commissionBps)} %`, locale), date: day(m.intro.endsOn) })}
                {m.ownerNameListing && x.ownerName} · {st.qualityLabels.mandateStatus[m.status]}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="settings" className="mt-8 max-w-2xl rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="settings" className="mb-3 text-title-s font-semibold">
          {x.settings}
        </h2>
        <ActionForm action={saveQualitySettingsAction} submit={x.save} label={x.settingsLabel}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="q-full" className={labelClass}>
                {x.fullCommission}
              </label>
              <input id="q-full" name="fullCommission" defaultValue={bpsToPercent(settings.defaultCommissionBps)} className={fieldClass} inputMode="decimal" />
            </div>
            <div>
              <label htmlFor="q-remote" className={labelClass}>
                {x.remoteCommission}
              </label>
              <input id="q-remote" name="remoteCommission" defaultValue={bpsToPercent(settings.remoteCommissionBps)} className={fieldClass} inputMode="decimal" />
            </div>
            <div>
              <label htmlFor="q-notice" className={labelClass}>
                {x.notice}
              </label>
              <input id="q-notice" name="noticeDays" defaultValue={settings.mandateNoticeDays} className={fieldClass} inputMode="numeric" />
            </div>
            <div>
              <label htmlFor="q-below" className={labelClass}>
                {x.alertBelow}
              </label>
              <input id="q-below" name="alertBelow" defaultValue={settings.qualityAlertBelow} className={fieldClass} inputMode="numeric" />
            </div>
            <div>
              <label htmlFor="q-drop" className={labelClass}>
                {x.dropPoints}
              </label>
              <input id="q-drop" name="dropPoints" defaultValue={settings.qualityDropPoints} className={fieldClass} inputMode="numeric" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="q-approval" className={labelClass}>
                {x.approvalDefault}
              </label>
              <input id="q-approval" name="approvalDefault" defaultValue={settings.expenseApprovalDefaultCents === null ? "" : centimesToDirhams(settings.expenseApprovalDefaultCents)} className={fieldClass} inputMode="decimal" dir="ltr" />
            </div>
          </div>
        </ActionForm>
      </section>
    </AdminPage>
  );
}
