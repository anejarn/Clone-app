import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { AiNotConfiguredBanner } from "@/components/admin/ai/AiBanner";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { aiProvider } from "@/lib/ai";
import { AI_MODELS, DEFAULT_MODEL, formatUsd } from "@/lib/ai/models";
import { fill, staffDateTime, staffMessages } from "@/lib/i18n/staff";
import { saveAiSettingsAction } from "./actions";
import { requireAdminPage } from "@/lib/server/authz";
import { AI_FEATURES, getAiSettings } from "@/lib/server/ai/settings";
import { aiUsageOverview } from "@/lib/server/ai/usage";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Intelligence artificielle");

const card = "rounded-lg border border-line bg-white p-4 md:p-6";

/** Paramètres → IA (ADMIN, Lot 13): switches per feature, quotas, model, data-transfer notice, this month's use. */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const access = await requireAdminPage("/admin/parametres");
  const [s, usage] = await Promise.all([getAiSettings(access.organizationId), aiUsageOverview(access.organizationId)]);
  const provider = aiProvider();
  const locale = access.user.locale ?? "fr";
  const st = staffMessages(locale);
  const x = st.settings.aiPage;
  const nf = (n: number) => n.toLocaleString(locale === "en" ? "en-GB" : "fr-FR");
  const KIND_LABEL = x.kind as Record<string, string>;
  const STATUS_LABEL = x.status as Record<string, string>;
  return (
    <AdminPage
      title={st.titles["Intelligence artificielle"]}
      locale={locale}
      intro={
        <>
          <Link href="/admin/parametres" className="underline underline-offset-2">
            {st.titles["Paramètres"]}
          </Link>
          {x.intro}
        </>
      }
    >
      <div className="space-y-6">
        {!provider.configured && <AiNotConfiguredBanner text={x.notConfigured} />}
        {provider.name === "mock" && (
          <p role="note" className="rounded-lg border-2 border-error bg-white p-4 font-medium text-error" data-testid="ai-mock-banner">
            {x.mock}
          </p>
        )}

        <section aria-labelledby="notice-title" className={card} data-testid="ai-transfer-notice">
          <h2 id="notice-title" className="mb-2 text-title-s font-semibold">
            {x.notice}
          </h2>
          <div className="space-y-2 text-ink-muted">
            <p>
              {x.notice1a}
              <strong className="text-ink">DeepSeek</strong>
              {x.notice1b}
              <strong className="text-ink">{x.notice1c}</strong>
              {x.notice1d}
            </p>
            <p>{x.notice2}</p>
            <p>{x.notice3}</p>
          </div>
        </section>

        <section aria-labelledby="ai-settings-title" className={card}>
          <h2 id="ai-settings-title" className="mb-3 text-title-s font-semibold">
            {x.settings}
          </h2>
          <ActionForm action={saveAiSettingsAction} submit={x.save} testId="ai-settings-form" className="space-y-4">
            <label className="flex items-start gap-2 font-medium">
              <input type="checkbox" name="noticeAccepted" defaultChecked={!!s.noticeAcceptedAt} className="mt-1 size-4" />
              <span>
                {x.accept}
                {s.noticeAcceptedAt && <span className="block text-caption text-ink-muted">{fill(x.acceptedOn, { date: staffDateTime(s.noticeAcceptedAt, locale) })}</span>}
              </span>
            </label>
            <fieldset className="space-y-2">
              <legend className="mb-1 font-semibold">{x.features}</legend>
              {AI_FEATURES.map((f) => (
                <label key={f} className="flex items-center gap-2">
                  <input type="checkbox" name={f} defaultChecked={s[f]} className="size-4" />
                  {x.feature[f]}
                </label>
              ))}
              <label className="flex items-center gap-2 ps-6">
                <input type="checkbox" name="dailySummaryEmail" defaultChecked={s.dailySummaryEmail} className="size-4" />
                {x.summaryEmail}
              </label>
            </fieldset>
            <div className="grid gap-4 md:grid-cols-3">
              <label className="block">
                <span className={labelClass}>{x.requestQuota}</span>
                <input name="monthlyRequestQuota" inputMode="numeric" defaultValue={s.monthlyRequestQuota} className={fieldClass} />
              </label>
              <label className="block">
                <span className={labelClass}>{x.tokenQuota}</span>
                <input name="monthlyTokenQuota" inputMode="numeric" defaultValue={s.monthlyTokenQuota} className={fieldClass} />
              </label>
              <label className="block">
                <span className={labelClass}>{x.model}</span>
                <select name="model" defaultValue={s.model ?? ""} className={fieldClass}>
                  <option value="">{fill(x.defaultModel, { model: provider.defaultModel || DEFAULT_MODEL })}</option>
                  {Object.entries(AI_MODELS).map(([id, m]) => (
                    <option key={id} value={id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </ActionForm>
        </section>

        <section aria-labelledby="ai-usage-title" className={card} data-testid="ai-usage">
          <h2 id="ai-usage-title" className="mb-3 text-title-s font-semibold">
            {x.usage}
          </h2>
          <p data-testid="ai-usage-month">
            {fill(x.usageLine, { requests: nf(usage.month.requests), requestQuota: nf(s.monthlyRequestQuota), tokens: nf(usage.month.tokens), tokenQuota: nf(s.monthlyTokenQuota), cost: formatUsd(usage.month.costMicroUsd) })}
          </p>
          <p className="mt-1 text-caption text-ink-muted">{x.costHelp}</p>
          {usage.byKind.length > 0 && (
            <ul className="mt-3 list-disc ps-5">
              {usage.byKind.map((k) => (
                <li key={k.kind}>{fill(x.byKind, { kind: KIND_LABEL[k.kind] ?? k.kind, requests: nf(k.requests), tokens: nf(k.tokens), cost: formatUsd(k.costMicroUsd) })}</li>
              ))}
            </ul>
          )}
          <h3 className="mb-2 mt-5 font-semibold">{x.journal}</h3>
          {usage.recent.length === 0 ? (
            <p className="text-ink-muted">{x.none}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-start text-caption" data-testid="ai-journal">
                <thead>
                  <tr className="border-b border-line">
                    <th className="py-2 pe-3 text-start">{x.date}</th>
                    <th className="py-2 pe-3 text-start">{x.featureCol}</th>
                    <th className="py-2 pe-3 text-start">{x.by}</th>
                    <th className="py-2 pe-3 text-start">{x.result}</th>
                    <th className="py-2 pe-3 text-start">{x.tokens}</th>
                    <th className="py-2 pe-3 text-start">{x.cost}</th>
                    <th className="py-2 text-start">{x.masked}</th>
                  </tr>
                </thead>
                <tbody>
                  {usage.recent.map((r) => (
                    <tr key={r.id} className="border-b border-line last:border-0">
                      <td className="py-2 pe-3">{staffDateTime(r.createdAt, locale)}</td>
                      <td className="py-2 pe-3">{KIND_LABEL[r.kind] ?? r.kind}</td>
                      <td className="py-2 pe-3">{r.actor}</td>
                      <td className="py-2 pe-3">
                        {STATUS_LABEL[r.status]}
                        {r.errorCode && r.status !== "REFUSED" ? ` (${r.errorCode})` : ""}
                      </td>
                      <td className="py-2 pe-3">{nf(r.promptTokens + r.completionTokens)}</td>
                      <td className="py-2 pe-3">{formatUsd(r.costMicroUsd)}</td>
                      <td className="py-2">{r.redactions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </AdminPage>
  );
}
