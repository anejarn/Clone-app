import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { box, SyndicTabs } from "@/components/admin/syndic/SyndicTabs";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { requireAdminPage } from "@/lib/server/authz";
import { staffCopro } from "@/lib/server/syndic/staff-context";
import { staffTitle } from "@/lib/server/staff-metadata";
import { CALLS_PER_YEAR } from "@/lib/syndic/params";
import { updateInfoAction, updateSettingsAction } from "../../actions";

export const generateMetadata = staffTitle("Copropriété");

const pct = (bps: number) => String(bps / 100).replace(".", ",");

/**
 * A copropriété's parameters (V2-5). None is a verified legal rule: each default is to be validated by a lawyer, which
 * the page says next to them (docs/SYNDIC.md lists them).
 */
export default function Page(props: PageProps<"/admin/syndic/[id]/parametres">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/syndic/[id]/parametres">) {
  const { id } = await params;
  const { locale, t, copro } = await staffCopro(await requireAdminPage("/admin/syndic"), id);
  const s = t.settings;
  const field = (name: string, label: string, value: string | number, legal = true) => (
    <div>
      <label htmlFor={name} className={labelClass}>
        {label}
      </label>
      <input id={name} name={name} defaultValue={value} className={fieldClass} />
      {legal && <p className="mt-1 text-micro text-ink-muted">{t.legal}</p>}
    </div>
  );
  return (
    <AdminPage title={copro.name} locale={locale}>
      <SyndicTabs coproId={id} active="settings" t={t} />
      <ActionForm action={updateInfoAction.bind(null, id)} submit={s.saveInfo} className={`${box} mb-6 grid gap-2 sm:grid-cols-3`}>
        <h2 className="font-semibold sm:col-span-3">{s.info}</h2>
        {field("name", s.name, copro.name, false)}
        {field("address", s.address, copro.address, false)}
        {field("city", s.city, copro.city, false)}
      </ActionForm>
      <ActionForm action={updateSettingsAction.bind(null, id)} submit={s.save} className={`${box} grid gap-3 sm:grid-cols-2`} testId="syndic-settings">
        <h2 className="font-semibold sm:col-span-2">{s.params}</h2>
        <p className="rounded-sm border border-line bg-surface-2 p-3 text-caption sm:col-span-2" data-testid="syndic-legal-note">
          {s.legalNote}
        </p>
        <div>
          <label htmlFor="callsPerYear" className={labelClass}>
            {s.callsPerYear}
          </label>
          <select id="callsPerYear" name="callsPerYear" defaultValue={copro.callsPerYear} className={fieldClass}>
            {CALLS_PER_YEAR.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
        {field("worksFund", s.worksFund, pct(copro.worksFundBps))}
        {field("dueDays", s.dueDays, copro.paymentDueDays)}
        {field("delays", s.delays, copro.reminderDelaysDays.join(", "))}
        {field("quorum", s.quorum, pct(copro.quorumBps))}
        {field("notice", s.notice, copro.noticeDays)}
        {field("absolute", s.absolute, pct(copro.absoluteThresholdBps))}
        {field("qualified", s.qualified, pct(copro.qualifiedThresholdBps))}
        {field("double", s.double, pct(copro.doubleThresholdBps))}
        {field("doubleHeadcount", s.doubleHeadcount, pct(copro.doubleHeadcountBps))}
        {field("maxProxies", s.maxProxies, copro.maxProxiesPerHolder)}
        <label className="inline-flex min-h-11 items-center gap-2 sm:col-span-2">
          <input type="checkbox" name="autoReminders" defaultChecked={copro.autoReminders} className="size-5" />
          {s.autoReminders}
        </label>
        <label className="inline-flex min-h-11 items-center gap-2 sm:col-span-2">
          <input type="checkbox" name="debtorCouncil" defaultChecked={copro.debtorNamesToCouncil} className="size-5" />
          {s.debtorCouncil}
        </label>
        <label className="inline-flex min-h-11 items-center gap-2 sm:col-span-2">
          <input type="checkbox" name="debtorAll" defaultChecked={copro.debtorNamesToAll} className="size-5" />
          {s.debtorAll}
        </label>
      </ActionForm>
    </AdminPage>
  );
}
