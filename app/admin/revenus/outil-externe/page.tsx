import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffDateTime, staffMad, staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { publicOrigin } from "@/lib/server/guide/share";
import { toolOverview } from "@/lib/server/revenue/tool";
import { staffTitle } from "@/lib/server/staff-metadata";
import { issueToolTokenAction, revokeToolTokenAction, saveToolNameAction, setExternalPricingAction } from "../dynamic-actions";

export const generateMetadata = staffTitle("Outil de prix externe");

/** V2-4: the external dynamic-pricing tool: its name, its import address, the homes whose prices it owns. */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { organizationId, user } = await requireAdminPage("/admin/revenus");
  const locale = user.locale ?? "fr";
  const m = staffMessages(locale);
  const t = m.dynamic.tool;
  const o = await toolOverview(organizationId, await publicOrigin());
  const mad = (c: number) => staffMad(c, locale);
  return (
    <AdminPage title={t.title} intro={t.intro} locale={locale}>
      <Link href="/admin/revenus" className="mb-4 inline-block font-medium underline underline-offset-2">
        {m.revenue.back}
      </Link>
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="tool" className="rounded-lg border border-line bg-white p-4 md:p-6">
          <ActionForm action={saveToolNameAction} submit={t.saveName} className="space-y-3" testId="tool-name">
            <label className="block">
              <span className={labelClass}>{t.name}</span>
              <input name="name" maxLength={80} defaultValue={o.name} className={fieldClass} />
            </label>
          </ActionForm>
          <h2 id="tool" className="mt-6 text-title-s font-semibold">
            {t.address}
          </h2>
          {o.url ? (
            <>
              <p className="mt-2 break-all rounded-sm bg-surface-2 p-3 font-mono text-caption" dir="ltr" data-testid="tool-url">
                {o.url}
              </p>
              {o.issuedAt && <p className="mt-1 text-caption text-ink-muted">{fill(t.issued, { date: staffDateTime(o.issuedAt, locale) })}</p>}
              <div className="mt-3 flex flex-wrap gap-3">
                <ActionForm action={issueToolTokenAction} submit={t.regenerate} variant="outline" className="space-y-2" confirmText={t.confirmRegenerate} />
                <ActionForm action={revokeToolTokenAction} submit={t.revoke} variant="link" className="space-y-2" confirmText={t.confirmRevoke} />
              </div>
            </>
          ) : (
            <>
              <p className="mt-2 text-ink-muted">{t.noAddress}</p>
              <ActionForm action={issueToolTokenAction} submit={t.issue} className="mt-3 space-y-2" testId="tool-issue" />
            </>
          )}
        </section>
        <section aria-labelledby="format" className="rounded-lg border border-line bg-white p-4 md:p-6">
          <h2 id="format" className="text-title-s font-semibold">
            {t.format}
          </h2>
          <p className="mt-2 break-words text-caption text-ink-muted" dir="ltr">
            {t.formatHelp}
          </p>
        </section>
      </div>
      <section aria-labelledby="homes" className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="homes" className="text-title-s font-semibold">
          {t.homes}
        </h2>
        <p className="mt-1 text-caption text-ink-muted">{t.homesHelp}</p>
        <ul className="mt-3 divide-y divide-line" data-testid="tool-homes">
          {o.homes.map((h) => (
            <li key={h.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <Link href={`/admin/revenus/${h.id}`} className="font-medium underline underline-offset-2">
                  {h.title}
                </Link>
                <p className="text-caption text-ink-muted">
                  {h.managed ? `${t.bounds} : ${mad(h.managed.floorCents)} – ${mad(h.managed.ceilingCents)} · ${t.status} ${h.managed.externalPricing ? t.byTool : t.bySigma}` : t.notManaged}
                </p>
              </div>
              {h.managed && (o.url || h.managed.externalPricing) && (
                <ActionForm action={setExternalPricingAction.bind(null, h.id, !h.managed.externalPricing)} submit={h.managed.externalPricing ? t.take : t.give} variant="outline" className="shrink-0 space-y-2" />
              )}
            </li>
          ))}
        </ul>
      </section>
    </AdminPage>
  );
}
