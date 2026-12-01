import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ResidentTabs, residentCard } from "@/components/admin/resident/ResidentTabs";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import type { ResidentServiceKind } from "@/lib/generated/prisma/enums";
import { fill, staffMad, staffMessages, type StaffMessages } from "@/lib/i18n/staff";
import { checklistText, DEFAULT_RESIDENT_CHECKLISTS, RESIDENT_KINDS } from "@/lib/resident/offers";
import { slotsText } from "@/lib/resident/slots";
import { requireAdminPage } from "@/lib/server/authz";
import { residentSettings, staffOffers, type OfferRow } from "@/lib/server/resident/catalog";
import { staffTitle } from "@/lib/server/staff-metadata";
import { saveOfferAction, settingsAction } from "../actions";

export const generateMetadata = staffTitle("Catalogue des services aux résidents");

const amount = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2));

/** The catalogue of residents' services and its parameters (V2-6): organization parameters, nothing hard-coded. */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

function OfferFields({ t, kind, o }: { t: StaffMessages["resident"]; kind: ResidentServiceKind; o: OfferRow | null }) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <input type="hidden" name="kind" value={kind} />
      <label>
        <span className={labelClass}>{t.catalogue.labelFr}</span>
        <input name="labelFr" required maxLength={160} defaultValue={o?.label.fr ?? ""} className={fieldClass} />
      </label>
      <label>
        <span className={labelClass}>{t.catalogue.labelAr}</span>
        <input name="labelAr" maxLength={160} dir="rtl" defaultValue={o?.label.ar ?? ""} className={fieldClass} />
      </label>
      <label>
        <span className={labelClass}>{t.catalogue.labelEn}</span>
        <input name="labelEn" maxLength={160} defaultValue={o?.label.en ?? ""} className={fieldClass} />
      </label>
      <label>
        <span className={labelClass}>{t.catalogue.labelEs}</span>
        <input name="labelEs" maxLength={160} defaultValue={o?.label.es ?? ""} className={fieldClass} />
      </label>
      <label className="md:col-span-2">
        <span className={labelClass}>{t.catalogue.description}</span>
        <input name="description" maxLength={1000} defaultValue={o?.description.fr ?? ""} className={fieldClass} />
      </label>
      {kind !== "MAINTENANCE" && (
        <label>
          <span className={labelClass}>{t.catalogue.price}</span>
          <input name="price" inputMode="decimal" required defaultValue={amount(o?.priceCents ?? null)} className={fieldClass} />
        </label>
      )}
      <label>
        <span className={labelClass}>{t.catalogue.cost}</span>
        <input name="cost" inputMode="decimal" defaultValue={amount(o?.costCents ?? 0)} className={fieldClass} />
      </label>
      {kind === "CLEANING" && (
        <label>
          <span className={labelClass}>{t.catalogue.duration}</span>
          <input name="duration" inputMode="numeric" required defaultValue={o?.durationMinutes ?? 120} className={fieldClass} />
        </label>
      )}
      {kind === "MONITORING" && (
        <label>
          <span className={labelClass}>{t.catalogue.visits}</span>
          <input name="visits" inputMode="numeric" required defaultValue={o?.visitsPerMonth ?? 2} className={fieldClass} />
        </label>
      )}
      <label>
        <span className={labelClass}>{t.catalogue.position}</span>
        <input name="position" inputMode="numeric" defaultValue={o?.position ?? 0} className={fieldClass} />
      </label>
      <label className="md:col-span-2">
        <span className={labelClass}>{t.catalogue.checklist}</span>
        <textarea name="checklist" rows={4} defaultValue={checklistText(o?.checklist.length ? o.checklist : DEFAULT_RESIDENT_CHECKLISTS[kind])} className={`${fieldClass} h-auto py-2`} />
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="active" defaultChecked={o?.active ?? true} />
        <span>{t.catalogue.active}</span>
      </label>
    </div>
  );
}

async function Content() {
  const access = await requireAdminPage("/admin/services-residents");
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale).resident;
  const [offers, settings] = await Promise.all([staffOffers(access.organizationId), residentSettings(access.organizationId)]);
  return (
    <AdminPage title={t.catalogue.title} intro={t.catalogue.intro} locale={locale}>
      <ResidentTabs t={t} active="catalogue" />
      {RESIDENT_KINDS.map((kind) => {
        const list = offers.filter((o) => o.kind === kind);
        return (
          <section key={kind} className="mb-6" aria-labelledby={`kind-${kind}`}>
            <h2 id={`kind-${kind}`} className="mb-2 text-title-s font-semibold">
              {t.kind[kind]}
            </h2>
            {list.length === 0 && <p className="text-caption text-ink-muted">{t.catalogue.empty}</p>}
            <ul className="space-y-2" data-testid={`resident-offers-${kind}`}>
              {list.map((o) => (
                <li key={o.id} className={residentCard}>
                  <details>
                    <summary className="cursor-pointer">
                      <span className="font-semibold">{o.label.fr}</span>
                      <span className="ms-2 text-caption text-ink-muted">
                        {o.priceCents === null ? t.catalogue.onQuote : fill(t.catalogue.perUnit, { price: staffMad(o.priceCents, locale), cost: staffMad(o.costCents, locale) })}
                        {!o.active && ` · ${t.catalogue.inactive}`}
                      </span>
                    </summary>
                    <ActionForm action={saveOfferAction.bind(null, o.id)} submit={t.catalogue.save} className="mt-3 space-y-3">
                      <OfferFields t={t} kind={kind} o={o} />
                    </ActionForm>
                  </details>
                </li>
              ))}
              <li className={residentCard}>
                <details>
                  <summary className="cursor-pointer font-semibold">{t.catalogue.new}</summary>
                  <ActionForm action={saveOfferAction.bind(null, null)} submit={t.catalogue.save} className="mt-3 space-y-3">
                    <OfferFields t={t} kind={kind} o={null} />
                  </ActionForm>
                </details>
              </li>
            </ul>
          </section>
        );
      })}
      <section className={residentCard} aria-labelledby="settings">
        <h2 id="settings" className="text-title-s font-semibold">
          {t.settings.title}
        </h2>
        <ActionForm action={settingsAction} submit={t.settings.save} className="mt-3 grid gap-3 md:grid-cols-2">
          <label>
            <span className={labelClass}>{t.settings.lead}</span>
            <input name="lead" inputMode="numeric" required defaultValue={settings.leadHours} className={fieldClass} />
          </label>
          <label>
            <span className={labelClass}>{t.settings.cancel}</span>
            <input name="cancel" inputMode="numeric" required defaultValue={settings.cancelNoticeHours} className={fieldClass} />
          </label>
          <label>
            <span className={labelClass}>{t.settings.validity}</span>
            <input name="validity" inputMode="numeric" required defaultValue={settings.quoteValidityDays} className={fieldClass} />
          </label>
          <label>
            <span className={labelClass}>{t.settings.slots}</span>
            <input name="slots" required defaultValue={slotsText(settings.slots)} className={fieldClass} />
          </label>
        </ActionForm>
      </section>
    </AdminPage>
  );
}
