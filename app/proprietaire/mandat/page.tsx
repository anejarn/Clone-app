import type { Metadata } from "next";
import { Suspense } from "react";
import { card, OwnerFallback, OwnerFrame } from "@/components/owner/OwnerFrame";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { ownerAmount, ownerDate, ownerPercent } from "@/lib/i18n/bidi";
import { fill } from "@/lib/i18n/owner";
import { centimesToDirhams } from "@/lib/money";
import { ownerContext } from "@/lib/server/owner/context";
import { pendingApprovals } from "@/lib/server/quality/approvals";
import { listMandates } from "@/lib/server/quality/mandates";
import { organizationOwnerRules, ownerSettings } from "@/lib/server/quality/owner-settings";
import { decideExpenseAction, saveOwnerSettingsAction, terminateMandateAction } from "../actions";

export const metadata: Metadata = { title: "Mandat" };

/**
 * The owner's mandates (type, commission, « au nom du propriétaire », termination without fees after the notice), the
 * expenses waiting for their approval, and their settings (approval threshold, residency, bank account) — Lot 11.
 */
export default function Page() {
  return (
    <Suspense fallback={<OwnerFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { viewer, locale, t } = await ownerContext("/proprietaire/mandat");
  const [mandates, approvals, settings, rules] = await Promise.all([listMandates(viewer.organizationId, { ownerId: viewer.userId }), pendingApprovals(viewer.organizationId, viewer.userId), ownerSettings(viewer.organizationId, viewer.userId), organizationOwnerRules(viewer.organizationId)]);
  const m = t.mandate;
  return (
    <OwnerFrame locale={locale} t={t} active="mandate" here="/proprietaire/mandat" title={m.title} intro={m.intro}>
      <section aria-labelledby="mandates">
        <h2 id="mandates" className="mb-3 text-title-s font-semibold">
          {m.mandates}
        </h2>
        {mandates.length === 0 ? (
          <p className={card}>{m.none}</p>
        ) : (
          <ul className="space-y-4" data-testid="owner-mandates">
            {mandates.map((x) => (
              <li key={x.id} className={card} data-status={x.status}>
                <h3 className="font-semibold">
                  {x.listingTitle} · {m.statuses[x.status]}
                </h3>
                <p className="mt-1">{fill(m.details, { type: m.types[x.type], pct: ownerPercent(x.commissionBps, locale), date: ownerDate(x.startsOn, locale), days: String(x.noticeDays) })}</p>
                {x.intro && (
                  <p className="mt-1" data-testid="owner-mandate-intro">
                    {fill(m.offer, { pct: ownerPercent(x.intro.commissionBps, locale), date: ownerDate(x.intro.endsOn, locale), normal: ownerPercent(x.commissionBps, locale) })} <span className="text-caption text-ink-muted">{rules.financeAllocation === "CHECKOUT" ? m.offerCheckout : m.offerNights}</span>
                  </p>
                )}
                {x.ownerNameListing && <p className="mt-1 text-caption text-ink-muted">{m.ownerName}</p>}
                {x.terminationEffectiveOn && (
                  <p className="mt-2">
                    {fill(m.endsOn, { date: ownerDate(x.terminationEffectiveOn, locale) })} {x.ownerKeepsListing ? m.keeps : m.loses}
                  </p>
                )}
                {x.status === "ACTIVE" && (
                  <details className="mt-3">
                    <summary className="cursor-pointer font-semibold underline underline-offset-2">{m.terminate}</summary>
                    <p className="mt-2 text-caption">{fill(m.terminateIntro, { days: String(x.noticeDays) })}</p>
                    <p className="mt-1 text-caption">{x.ownerNameListing ? m.keeps : m.loses}</p>
                    <ActionForm action={terminateMandateAction.bind(null, x.id)} submit={m.terminate} label={m.terminate} className="mt-2 space-y-3">
                      <div>
                        <label htmlFor={`c-${x.id}`} className={labelClass}>
                          {m.confirmLabel}
                        </label>
                        <input id={`c-${x.id}`} name="confirm" required autoComplete="off" className={fieldClass} dir="ltr" />
                      </div>
                      <div>
                        <label htmlFor={`r-${x.id}`} className={labelClass}>
                          {m.reason}
                        </label>
                        <input id={`r-${x.id}`} name="reason" maxLength={1000} className={fieldClass} />
                      </div>
                    </ActionForm>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="approvals" className="mt-8">
        <h2 id="approvals" className="mb-3 text-title-s font-semibold">
          {m.approvals}
        </h2>
        {approvals.length === 0 ? (
          <p className={card}>{m.noApprovals}</p>
        ) : (
          <ul className="space-y-3" data-testid="owner-approvals">
            {approvals.map((a) => (
              <li key={a.id} className={card}>
                <p className="font-semibold">
                  {a.description} · {ownerAmount(a.amountCents, locale)}
                </p>
                <p className="text-caption text-ink-muted">
                  {a.listingTitle} · {ownerDate(a.date, locale)}
                  {a.supplier && ` · ${a.supplier}`}
                </p>
                <div className="mt-3 flex flex-wrap gap-3">
                  <ActionForm action={decideExpenseAction.bind(null, a.id, true)} submit={m.approve} variant="primary" className="flex items-end gap-2" label={m.approve} />
                  <ActionForm action={decideExpenseAction.bind(null, a.id, false)} submit={m.refuse} variant="outline" className="flex items-end gap-2" label={m.refuse}>
                    <input name="note" aria-label={m.note} placeholder={m.note} maxLength={500} className={fieldClass} />
                  </ActionForm>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="settings" className={`mt-8 ${card}`}>
        <h2 id="settings" className="mb-3 text-title-s font-semibold">
          {m.settings}
        </h2>
        <ActionForm action={saveOwnerSettingsAction} submit={m.save} label={m.settings}>
          <div>
            <label htmlFor="o-threshold" className={labelClass}>
              {m.threshold}
            </label>
            <input id="o-threshold" name="threshold" inputMode="decimal" dir="ltr" defaultValue={settings.expenseApprovalThresholdCents === null ? "" : centimesToDirhams(settings.expenseApprovalThresholdCents)} className={fieldClass} aria-describedby="o-threshold-help" />
            <p id="o-threshold-help" className="mt-1 text-caption text-ink-muted" data-testid="owner-threshold-help">
              {rules.expenseApprovalDefaultCents === null ? m.thresholdNone : fill(m.thresholdDefault, { amount: ownerAmount(rules.expenseApprovalDefaultCents, locale) })}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="o-residency" className={labelClass}>
                {m.residency}
              </label>
              <select id="o-residency" name="residency" defaultValue={settings.residency} className={fieldClass}>
                <option value="RESIDENT">{m.residencies.RESIDENT}</option>
                <option value="NON_RESIDENT">{m.residencies.NON_RESIDENT}</option>
              </select>
            </div>
            <div>
              <label htmlFor="o-country" className={labelClass}>
                {m.country}
              </label>
              <input id="o-country" name="country" maxLength={2} dir="ltr" defaultValue={settings.residenceCountry} className={fieldClass} />
            </div>
            <div>
              <label htmlFor="o-holder" className={labelClass}>
                {m.holder}
              </label>
              <input id="o-holder" name="holder" maxLength={160} defaultValue={settings.accountHolder} className={fieldClass} />
            </div>
            <div>
              <label htmlFor="o-bank" className={labelClass}>
                {m.bank}
              </label>
              <input id="o-bank" name="bank" maxLength={160} defaultValue={settings.bankName} className={fieldClass} />
            </div>
            <div>
              <label htmlFor="o-account" className={labelClass}>
                {m.account}
              </label>
              <input id="o-account" name="bankAccount" autoComplete="off" dir="ltr" className={fieldClass} />
              {settings.bankAccountLast4 && <p className="mt-1 text-caption text-ink-muted">{fill(m.accountOnFile, { last4: settings.bankAccountLast4 })}</p>}
            </div>
            <div>
              <label htmlFor="o-swift" className={labelClass}>
                {m.swift}
              </label>
              <input id="o-swift" name="swift" maxLength={11} dir="ltr" defaultValue={settings.swiftBic} className={fieldClass} />
            </div>
          </div>
          <p className="text-caption text-ink-muted">{m.transferNote}</p>
        </ActionForm>
      </section>
    </OwnerFrame>
  );
}
