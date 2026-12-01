import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { card, CoownerFallback, CoownerFrame } from "@/components/coowner/CoownerFrame";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { ltr, ownerAmount, ownerDate } from "@/lib/i18n/bidi";
import { fill } from "@/lib/i18n/coowner";
import { addDaysIso } from "@/lib/resident/plan";
import { MAX_DAYS_AHEAD, slotText } from "@/lib/resident/slots";
import { residentOffers } from "@/lib/server/resident/catalog";
import { residentSettings, todayIso } from "@/lib/server/resident/common";
import { myPlans } from "@/lib/server/resident/plans";
import { residentLots } from "@/lib/server/resident/requests";
import { myRequests } from "@/lib/server/resident/views";
import { coownerContext, frameOf } from "@/lib/server/syndic/context";
import { endPlanAction, requestServiceAction, subscribePlanAction } from "../../actions";

export const metadata: Metadata = { title: "Services" };

/**
 * Services aux résidents (V2-6) for the copropriétaire: their requests, and the forms to ask for a maintenance job (on
 * devis), order gas, book a cleaning, subscribe a remote monitoring — for their own apartments only.
 */
export default function Page(props: PageProps<"/copropriete/[id]/services">) {
  return (
    <Suspense fallback={<CoownerFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/copropriete/[id]/services">) {
  const { id } = await params;
  const c = await coownerContext(`/copropriete/${id}/services`, id);
  const { t, locale } = c;
  const k = t.services;
  const [requests, offers, settings, { lots }, plans] = await Promise.all([myRequests(c.viewer, id), residentOffers(c.viewer.organizationId, locale), residentSettings(c.viewer.organizationId), residentLots(c.viewer, id), myPlans(c.viewer, id, locale)]);
  const today = todayIso();
  const minDay = today;
  const maxDay = addDaysIso(today, MAX_DAYS_AHEAD);
  const of = (kind: string) => offers.filter((o) => o.kind === kind);
  const lotSelect = (
    <label className="block">
      <span className={labelClass}>{k.lot}</span>
      <select name="lotId" required className={fieldClass}>
        {lots.map((l) => (
          <option key={l.id} value={l.id}>
            {fill(k.lotOption, { number: l.number })}
            {l.building ? ` · ${l.building.name}` : ""}
          </option>
        ))}
      </select>
    </label>
  );
  const whenFields = (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block">
        <span className={labelClass}>{k.day}</span>
        <input type="date" name="day" required min={minDay} max={maxDay} className={fieldClass} />
      </label>
      <label className="block">
        <span className={labelClass}>{k.slot}</span>
        <select name="slot" required className={fieldClass}>
            {settings.slots.map((s, i) => (
            <option key={i} value={i}>
              {slotText(s)}
            </option>
          ))}
        </select>
      </label>
      <input type="hidden" name="lead" value={settings.leadHours} />
      <p className="text-caption text-ink-muted sm:col-span-2">
        {fill(k.leadNote, { hours: settings.leadHours })} {fill(k.cancelNote, { hours: settings.cancelNoticeHours })}
      </p>
    </div>
  );
  return (
    <CoownerFrame {...frameOf(c)} active="services" here={`/copropriete/${id}/services`} title={k.title} intro={fill(k.intro, { org: c.organizationName })}>
      <section className="mb-8" aria-labelledby="mine">
        <h2 id="mine" className="mb-3 text-title-s font-semibold">
          {k.mine}
        </h2>
        {requests.length === 0 ? (
          <p className={card}>{k.none}</p>
        ) : (
          <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="resident-my-requests">
            {requests.map((r) => (
              <li key={r.id} data-testid="resident-my-request" data-status={r.status} data-kind={r.kind}>
                <Link href={`/copropriete/${id}/services/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3 hover:bg-surface-2">
                  <span>
                    <span className="block font-semibold">
                      {k.kind[r.kind]} · <bdi>{r.title}</bdi>
                    </span>
                    <span className="block text-caption text-ink-muted">
                      {r.lot} · {ltr(r.reference, locale)}
                      {r.serviceDate && <> · {fill(k.detail.planned, { date: ownerDate(r.serviceDate, locale), window: ltr(r.window ?? "", locale) })}</>}
                    </span>
                  </span>
                  <span className="text-caption">
                    <span className="font-semibold">{k.status[r.status]}</span>
                    {r.saleTotalCents !== null && <span className="ms-2">{ownerAmount(r.saleTotalCents, locale)}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <h2 className="mb-3 text-title-s font-semibold">{k.newRequest}</h2>
      {lots.length === 0 ? (
        <p className={`${card} mb-8`}>{k.noApartment}</p>
      ) : (
        <div className="mb-8 grid gap-4 lg:grid-cols-2">
          <details className={card} open={requests.length === 0}>
            <summary className="cursor-pointer font-semibold">{k.maintenance.title}</summary>
            <p className="mt-2 text-caption text-ink-muted">{k.maintenance.intro}</p>
            {of("MAINTENANCE").length === 0 ? (
              <p className="mt-2">{k.noOffer}</p>
            ) : (
              <ActionForm action={requestServiceAction.bind(null, id, "MAINTENANCE")} submit={k.submit} className="mt-3 space-y-3" testId="resident-maintenance-form">
                {lotSelect}
                <label className="block">
                  <span className={labelClass}>{k.maintenance.category}</span>
                  <select name="offerId" required className={fieldClass}>
                    {of("MAINTENANCE").map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={labelClass}>{k.maintenance.subject}</span>
                  <input name="subject" maxLength={160} className={fieldClass} />
                </label>
                <label className="block">
                  <span className={labelClass}>{k.maintenance.description}</span>
                  <textarea name="description" required minLength={5} maxLength={4000} rows={4} className={`${fieldClass} h-auto py-2`} />
                </label>
                <label className="block">
                  <span className={labelClass}>{k.maintenance.photos}</span>
                  <input name="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple className="block w-full text-caption" />
                </label>
              </ActionForm>
            )}
          </details>

          <details className={card}>
            <summary className="cursor-pointer font-semibold">{k.gas.title}</summary>
            <p className="mt-2 text-caption text-ink-muted">{k.gas.intro}</p>
            {of("GAS").length === 0 ? (
              <p className="mt-2">{k.noOffer}</p>
            ) : (
              <ActionForm action={requestServiceAction.bind(null, id, "GAS")} submit={k.submit} className="mt-3 space-y-3" testId="resident-gas-form">
                {lotSelect}
                <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
                  <label className="block">
                    <span className={labelClass}>{k.gas.type}</span>
                    <select name="offerId" required className={fieldClass}>
                      {of("GAS").map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label} · {fill(k.unitPrice, { price: ownerAmount(o.priceCents ?? 0, locale) })}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className={labelClass}>{k.gas.quantity}</span>
                    <input name="quantity" type="number" min={1} max={10} defaultValue={1} required className={fieldClass} />
                  </label>
                </div>
                {whenFields}
                <p className="text-caption text-ink-muted">{k.payNote}</p>
              </ActionForm>
            )}
          </details>

          <details className={card}>
            <summary className="cursor-pointer font-semibold">{k.cleaning.title}</summary>
            <p className="mt-2 text-caption text-ink-muted">{k.cleaning.intro}</p>
            {of("CLEANING").length === 0 ? (
              <p className="mt-2">{k.noOffer}</p>
            ) : (
              <ActionForm action={requestServiceAction.bind(null, id, "CLEANING")} submit={k.submit} className="mt-3 space-y-3" testId="resident-cleaning-form">
                {lotSelect}
                <label className="block">
                  <span className={labelClass}>{k.cleaning.package}</span>
                  <select name="offerId" required className={fieldClass}>
                    {of("CLEANING").map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label} · {fill(k.cleaning.duration, { hours: ((o.durationMinutes ?? 60) / 60).toLocaleString(locale === "en" ? "en" : "fr") })} · {ownerAmount(o.priceCents ?? 0, locale)}
                      </option>
                    ))}
                  </select>
                </label>
                {whenFields}
                <p className="text-caption text-ink-muted">{k.payNote}</p>
              </ActionForm>
            )}
          </details>

          <details className={card} id="suivi">
            <summary className="cursor-pointer font-semibold">{k.monitoring.title}</summary>
            <p className="mt-2 text-caption text-ink-muted">{k.monitoring.intro}</p>
            {of("MONITORING").length === 0 ? (
              <p className="mt-2">{k.noOffer}</p>
            ) : (
              <ActionForm action={subscribePlanAction.bind(null, id)} submit={k.monitoring.subscribe} className="mt-3 space-y-3" testId="resident-monitoring-form">
                {lotSelect}
                <label className="block">
                  <span className={labelClass}>{k.monitoring.plan}</span>
                  <select name="offerId" required className={fieldClass}>
                    {of("MONITORING").map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label} · {fill(k.monitoring.visits, { n: o.visitsPerMonth ?? 1 })} · {fill(k.monitoring.perVisit, { price: ownerAmount(o.priceCents ?? 0, locale) })}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={labelClass}>{k.monitoring.notes}</span>
                  <textarea name="notes" maxLength={2000} rows={2} className={`${fieldClass} h-auto py-2`} />
                </label>
                <p className="text-caption text-ink-muted">{k.payNote}</p>
              </ActionForm>
            )}
          </details>
        </div>
      )}

      <section aria-labelledby="plans">
        <h2 id="plans" className="mb-3 text-title-s font-semibold">
          {k.monitoring.active}
        </h2>
        {plans.length === 0 ? (
          <p className={card}>{k.monitoring.none}</p>
        ) : (
          <ul className="space-y-3" data-testid="resident-my-plans">
            {plans.map((p) => (
              <li key={p.id} className={card} data-testid="resident-my-plan">
                <p className="font-semibold">
                  {p.lot} · {p.offer}
                </p>
                <p className="text-caption text-ink-muted">
                  {fill(k.monitoring.visits, { n: p.visitsPerMonth })} · {fill(k.monitoring.perVisit, { price: ownerAmount(p.visitPriceCents, locale) })} · {fill(k.monitoring.since, { date: ownerDate(p.startsOn, locale) })}
                  {p.endedOn && <> · {k.monitoring.ended}</>}
                </p>
                {p.nextVisit && <p className="text-caption">{fill(k.monitoring.next, { date: ownerDate(p.nextVisit, locale) })}</p>}
                <p className="mt-2 text-caption font-semibold">{k.monitoring.reports}</p>
                {p.reports.length === 0 ? (
                  <p className="text-caption text-ink-muted">{k.monitoring.noReport}</p>
                ) : (
                  <ul className="text-caption" data-testid="resident-plan-reports">
                    {p.reports.map((r) => (
                      <li key={r.id}>
                        <Link href={`/copropriete/${id}/services/${r.id}`} className="underline">
                          {r.serviceDate ? ownerDate(r.serviceDate, locale) : ltr(r.id, locale)}
                        </Link>
                        {" · "}
                        <a href={`/copropriete/${id}/services/${r.id}/rapport`} target="_blank" rel="noopener" className="underline">
                          {k.detail.reportPdf}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                {!p.endedOn && <ActionForm action={endPlanAction.bind(null, id, p.id)} submit={k.monitoring.end} variant="outline" confirmText={k.monitoring.confirmEnd} className="mt-3" />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </CoownerFrame>
  );
}
