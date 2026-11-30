import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ListingRateForm, OrgRateForm, RateDeleteButton, RetentionForm } from "@/components/admin/settings/SettingsForms";
import { requireAdminPage } from "@/lib/server/authz";
import { taxSettings } from "@/lib/server/declarations/tax";
import { formatTaxAmount } from "@/lib/tax/form";
import { fill, staffMessages } from "@/lib/i18n/staff";
import { isolate } from "@/lib/i18n/staff/text";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Paramètres");

const card = "rounded-lg border border-line bg-white p-4 md:p-6";

/** Paramètres (ADMIN): taxe de séjour (rates by date, exemptions, homes' own rates) and retention of identity data. */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const access = await requireAdminPage("/admin/parametres");
  const s = await taxSettings(access.organizationId);
  const locale = access.user.locale ?? "fr";
  const st = staffMessages(locale);
  const x = st.settings;
  const jjmmaaaa = (iso: string) => isolate(iso.split("-").reverse().join("/"), locale);
  const amount = (c: number) => isolate(locale === "en" ? `MAD ${formatTaxAmount(c).replace(" MAD", "").replace(/\s/g, ",").replace(/,(\d{2})$/, ".$1")}` : formatTaxAmount(c), locale);
  return (
    <AdminPage title={st.titles["Paramètres"]} intro={x.intro} locale={locale}>
      <div className="space-y-8">
        <p className="rounded-lg border border-line bg-white p-4">
          <Link href="/admin/parametres/ia" className="font-semibold underline underline-offset-2" data-testid="ai-settings-link">
            {x.ai}
          </Link>
          {x.aiHelp}
        </p>
        <section aria-labelledby="tax-title" className="space-y-4">
          <h2 id="tax-title" className="text-title-m font-semibold">
            {x.tax}
          </h2>
          <p role="note" className="rounded-lg border-2 border-error bg-white p-4 font-medium text-error" data-testid="tax-warning">
            {x.taxWarning}
          </p>
          <p className="text-ink-muted">{x.taxHelp}</p>
          <div className={card}>
            <h3 className="mb-3 text-title-s font-semibold">{x.orgRates}</h3>
            {s.orgRates.length === 0 ? (
              <p className="text-ink-muted" data-testid="no-tax-rate">
                {x.noRate}
              </p>
            ) : (
              <ul className="divide-y divide-line" data-testid="org-rates">
                {s.orgRates.map((r) => (
                  <li key={r.id} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between" data-testid="org-rate">
                    <div>
                      <p className="font-medium">
                        {fill(x.rateFrom, { date: jjmmaaaa(r.effectiveFrom), amount: amount(r.rateCents) })}
                        {r.inForce && <span className="ms-2 rounded-pill bg-brand-tint px-2 py-0.5 text-caption text-brand-deep">{x.inForce}</span>}
                      </p>
                      <p className="text-caption text-ink-muted">
                        {r.minorsExemptUnder === null ? x.minorsTaxed : fill(x.minorsExempt, { age: r.minorsExemptUnder })}
                        {r.residentsExempt ? x.residentsExempt : ""}
                        {r.note && ` · ${r.note}`}
                      </p>
                    </div>
                    {r.deletable && <RateDeleteButton kind="org" id={r.id} t={x.forms} />}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <OrgRateForm today={s.today} first={s.orgRates.length === 0} t={x.forms} />
          <div className={card}>
            <h3 className="mb-3 text-title-s font-semibold">{x.listingRates}</h3>
            {s.listingRates.length === 0 ? (
              <p className="text-ink-muted">{x.noListingRate}</p>
            ) : (
              <ul className="divide-y divide-line" data-testid="listing-rates">
                {s.listingRates.map((r) => (
                  <li key={r.id} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between">
                    <p>
                      <span className="font-medium">{r.listingTitle}</span>
                      {fill(x.listingRateFrom, { date: jjmmaaaa(r.effectiveFrom) })}
                      {r.rateCents === null ? x.orgRate : fill(x.perGuest, { amount: amount(r.rateCents) })}
                      {r.note && <span className="text-caption text-ink-muted"> · {r.note}</span>}
                    </p>
                    {r.deletable && <RateDeleteButton kind="listing" id={r.id} t={x.forms} />}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <ListingRateForm listings={s.listings} today={s.today} t={x.forms} />
        </section>

        <section aria-labelledby="retention-title" className="space-y-4">
          <h2 id="retention-title" className="text-title-m font-semibold">
            {x.identity}
          </h2>
          <p role="note" className="rounded-lg border-2 border-error bg-white p-4 font-medium text-error" data-testid="retention-warning">
            {x.retentionWarning}
          </p>
          <RetentionForm days={s.retentionDays} t={x.forms} />
          <p className="text-caption text-ink-muted">{x.retentionHelp}</p>
        </section>
      </div>
    </AdminPage>
  );
}
