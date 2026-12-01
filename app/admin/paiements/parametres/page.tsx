import Link from "next/link";
import { Fragment, Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffMessages } from "@/lib/i18n/staff";
import { bpsToPercent, centimesToDirhams } from "@/lib/money";
import { POLICIES } from "@/lib/payments/cancellation";
import { DISPLAY_CURRENCIES, MODES, tierText } from "@/lib/payments/settings";
import { requireAdminPage } from "@/lib/server/authz";
import { listingPaymentRules, paymentSettings } from "@/lib/server/payments/settings";
import { staffTitle } from "@/lib/server/staff-metadata";
import { saveListingRuleAction, saveSettingsAction } from "../actions";

export const generateMetadata = staffTitle("Paramètres des paiements");

/** V2-1: the organization's online-payment parameters and its homes' own rules (associés). */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { organizationId, user } = await requireAdminPage("/admin/paiements");
  const locale = user.locale ?? "fr";
  const all = staffMessages(locale).payments;
  const t = all.settings;
  const [s, homes] = await Promise.all([paymentSettings(organizationId), listingPaymentRules(organizationId)]);
  const check = (name: string, label: string, on: boolean) => (
    <label className="flex items-center gap-2">
      <input type="checkbox" name={name} defaultChecked={on} className="size-4" />
      <span>{label}</span>
    </label>
  );
  const num = (name: string, label: string, value: string) => (
    <div>
      <label htmlFor={name} className={labelClass}>
        {label}
      </label>
      <input id={name} name={name} defaultValue={value} inputMode="decimal" className={fieldClass} />
    </div>
  );
  return (
    <AdminPage title={t.title} intro={t.intro} locale={locale}>
      <Link href="/admin/paiements" className="mb-4 inline-block font-medium underline underline-offset-2">
        {t.back}
      </Link>
      <section className="rounded-lg border border-line bg-white p-4 md:p-6">
        <ActionForm action={saveSettingsAction} submit={t.save} className="grid gap-4 md:grid-cols-2" testId="payment-settings">
          <div className="space-y-2 md:col-span-2">
            {check("enabled", t.enabled, s.enabled)}
            {check("requireForConfirmation", t.requireForConfirmation, s.requireForConfirmation)}
            {check("servicesEnabled", t.servicesEnabled, s.servicesEnabled)}
            {check("residentEnabled", t.residentEnabled, s.residentEnabled)}
          </div>
          <div>
            <label htmlFor="bookingMode" className={labelClass}>
              {t.bookingMode}
            </label>
            <select id="bookingMode" name="bookingMode" defaultValue={s.bookingMode} className={fieldClass}>
              {MODES.map((m) => (
                <option key={m} value={m}>
                  {t.modes[m]}
                </option>
              ))}
            </select>
          </div>
          {num("depositPercent", t.depositPercent, bpsToPercent(s.depositBps))}
          {num("balanceDueDays", t.balanceDueDays, String(s.balanceDueDays))}
          {num("balanceReminderDays", t.balanceReminderDays, String(s.balanceReminderDays))}
          {num("feePercent", t.feePercent, bpsToPercent(s.feeBps))}
          {num("feeFixed", t.feeFixed, centimesToDirhams(s.feeFixedCents))}
          {num("checkoutMinutes", t.checkoutMinutes, String(s.checkoutMinutes))}
          {num("receiptPrefix", t.receiptPrefix, s.receiptPrefix)}
          <fieldset className="md:col-span-2">
            <legend className={labelClass}>{t.currencies}</legend>
            <div className="flex gap-4">
              {DISPLAY_CURRENCIES.map((c) => (
                <label key={c} className="flex items-center gap-2">
                  <input type="checkbox" name="displayCurrencies" value={c} defaultChecked={s.displayCurrencies.includes(c)} className="size-4" />
                  <span>{c}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor="cancellationDefault" className={labelClass}>
              {t.cancellationDefault}
            </label>
            <select id="cancellationDefault" name="cancellationDefault" defaultValue={s.cancellationDefault} className={fieldClass}>
              {POLICIES.map((p) => (
                <option key={p} value={p}>
                  {all.policy[p]}
                </option>
              ))}
            </select>
          </div>
          <p className="text-caption text-ink-muted md:col-span-2">{t.tiersHelp}</p>
          {POLICIES.map((p) => (
            <Fragment key={p}>{num(`tiers.${p}`, fill(t.tiers, { policy: all.policy[p] }), tierText(s.cancellationTiers[p]))}</Fragment>
          ))}
        </ActionForm>
      </section>
      <section className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="homes">
        <h2 id="homes" className="text-title-s font-semibold">
          {t.listings}
        </h2>
        <p className="mt-1 text-ink-muted">{t.listingsIntro}</p>
        <ul className="mt-4 space-y-3" data-testid="listing-rules">
          {homes.map((h) => (
            <li key={h.id} className="rounded-md border border-line p-3" data-testid="listing-rule" data-listing={h.id}>
              <p className="font-semibold">
                <bdi>{h.title}</bdi>
              </p>
              <ActionForm action={saveListingRuleAction.bind(null, h.id)} submit={t.saveListing} className="mt-2 flex flex-wrap items-end gap-3" label={h.title}>
                <label className="text-caption">
                  <span className="mb-1 block font-medium">{t.listingCols.mode}</span>
                  <select name="mode" defaultValue={h.paymentMode ?? ""} className="h-11 rounded-sm border border-ink-faint bg-white px-3">
                    <option value="">{t.inherit}</option>
                    {MODES.map((m) => (
                      <option key={m} value={m}>
                        {t.modes[m]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-caption">
                  <span className="mb-1 block font-medium">{t.listingCols.policy}</span>
                  <select name="policy" defaultValue={h.cancellationPolicy ?? ""} className="h-11 rounded-sm border border-ink-faint bg-white px-3">
                    <option value="">{t.inherit}</option>
                    {POLICIES.map((p) => (
                      <option key={p} value={p}>
                        {all.policy[p]}
                      </option>
                    ))}
                  </select>
                </label>
              </ActionForm>
            </li>
          ))}
        </ul>
      </section>
    </AdminPage>
  );
}
