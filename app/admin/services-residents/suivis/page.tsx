import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ResidentTabs, residentCard } from "@/components/admin/resident/ResidentTabs";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffDate, staffMad, staffMessages } from "@/lib/i18n/staff";
import { pickText } from "@/lib/resident/offers";
import { addDaysIso } from "@/lib/resident/plan";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { todayIso } from "@/lib/server/resident/common";
import { staffPlans } from "@/lib/server/resident/plans";
import { staffTitle } from "@/lib/server/staff-metadata";
import { createPlanAction, endPlanAction, runVisitsAction } from "../actions";

export const generateMetadata = staffTitle("Suivis à distance");

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** Remote-monitoring plans (V2-6): one per apartment, visits with check-list and photos, a report after each. */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const access = await requireAdminPage("/admin/services-residents");
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale).resident;
  const [plans, offers, owners] = await Promise.all([
    staffPlans(access.organizationId),
    db.residentOffer.findMany({ where: { organizationId: access.organizationId, kind: "MONITORING", active: true }, select: { id: true, label: true, priceCents: true, visitsPerMonth: true }, orderBy: { position: "asc" } }),
    db.coproOwner.findMany({
      where: { organizationId: access.organizationId, ownerships: { some: {} } },
      select: { id: true, name: true, copropriete: { select: { name: true } }, ownerships: { select: { lot: { select: { id: true, number: true } } } } },
      orderBy: [{ copropriete: { name: "asc" } }, { name: "asc" }],
    }),
  ]);
  const apartments = owners.flatMap((o) => o.ownerships.map((s) => ({ value: `${o.id}:${s.lot.id}`, label: `${o.copropriete.name} · ${o.name} · Lot ${s.lot.number}` })));
  return (
    <AdminPage title={t.plans.title} intro={t.plans.intro} locale={locale}>
      <ResidentTabs t={t} active="plans" />
      <div className="mb-4">
        <ActionForm action={runVisitsAction} submit={t.plans.run} variant="outline" className="flex flex-wrap items-center gap-3" />
      </div>
      {plans.length === 0 ? (
        <p className={residentCard}>{t.plans.empty}</p>
      ) : (
        <ul className="space-y-3" data-testid="resident-plans">
          {plans.map((p) => (
            <li key={p.id} className={residentCard} data-testid="resident-plan" data-ended={p.endedOn ? "1" : "0"}>
              <p className="font-semibold">
                {p.resident} · {p.copropriete} · {p.lot}
              </p>
              <p className="text-caption text-ink-muted">
                {p.offer} · {fill(t.plans.visits, { n: p.visitsPerMonth })} · {fill(t.plans.price, { price: staffMad(p.visitPriceCents, locale) })} · {p.endedOn ? fill(t.plans.ended, { date: staffDate(day(p.endedOn), locale) }) : fill(t.plans.since, { date: staffDate(day(p.startsOn), locale) })}
              </p>
              {p.nextVisit && (
                <p className="text-caption">
                  {t.plans.next} : {staffDate(day(p.nextVisit), locale)}
                </p>
              )}
              {p.notes && <p className="mt-1 whitespace-pre-line text-caption">{p.notes}</p>}
              {p.reports.length > 0 && (
                <p className="mt-1 text-caption">
                  {t.plans.reports} :{" "}
                  {p.reports.map((r, i) => (
                    <span key={r.id}>
                      {i > 0 && " · "}
                      <Link href={`/admin/services-residents/${r.id}`} className="underline">
                        {r.serviceDate ? staffDate(day(r.serviceDate), locale) : r.id}
                      </Link>
                    </span>
                  ))}
                </p>
              )}
              {!p.endedOn && <ActionForm action={endPlanAction.bind(null, p.id)} submit={t.plans.end} variant="outline" confirmText={t.plans.confirmEnd} className="mt-2" />}
            </li>
          ))}
        </ul>
      )}
      <section className={`${residentCard} mt-6`} aria-labelledby="new-plan">
        <h2 id="new-plan" className="text-title-s font-semibold">
          {t.plans.new}
        </h2>
        <ActionForm action={createPlanAction} submit={t.plans.create} className="mt-3 space-y-3">
          <label className="block">
            <span className={labelClass}>{t.plans.apartment}</span>
            <select name="apartment" required className={fieldClass}>
              {apartments.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={labelClass}>{t.plans.offer}</span>
            <select name="offerId" required className={fieldClass}>
              {offers.map((o) => (
                <option key={o.id} value={o.id}>
                  {pickText(o.label, locale)} · {fill(t.plans.visits, { n: o.visitsPerMonth ?? 1 })} · {fill(t.plans.price, { price: staffMad(o.priceCents ?? 0, locale) })}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={labelClass}>{t.plans.startsOn}</span>
            <input type="date" name="startsOn" required min={todayIso()} defaultValue={addDaysIso(todayIso(), 1)} className={fieldClass} />
          </label>
          <label className="block">
            <span className={labelClass}>{t.plans.notes}</span>
            <textarea name="notes" maxLength={2000} rows={2} className={`${fieldClass} h-auto py-2`} />
          </label>
        </ActionForm>
      </section>
    </AdminPage>
  );
}
