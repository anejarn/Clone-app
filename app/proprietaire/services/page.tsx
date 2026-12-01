import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { card, OwnerFallback, OwnerFrame } from "@/components/owner/OwnerFrame";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { ltr, ownerAmount, ownerDate } from "@/lib/i18n/bidi";
import { coownerMessages, fill } from "@/lib/i18n/coowner";
import { addDaysIso } from "@/lib/resident/plan";
import { MAX_DAYS_AHEAD, slotText } from "@/lib/resident/slots";
import { ownerContext } from "@/lib/server/owner/context";
import { residentOffers } from "@/lib/server/resident/catalog";
import { ownerScope, residentSettings, todayIso } from "@/lib/server/resident/common";
import { ownerHomes } from "@/lib/server/resident/requests";
import { scopeRequests } from "@/lib/server/resident/views";
import { requestOwnerServiceAction } from "./actions";

export const metadata: Metadata = { title: "Services" };

/**
 * Services for the owner's homes (V2 completion): the residents' services (V2-6) opened to the owners of the homes the
 * organization manages — their requests, and the forms to ask for a maintenance job (on devis), order gas or book a
 * cleaning, for their own homes only. Billed to the owner: paid directly, or deducted from their next statement when
 * the team chose so for the request. The service texts are the residents' catalog (same four languages).
 */
export default function Page() {
  return (
    <Suspense fallback={<OwnerFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const c = await ownerContext("/proprietaire/services");
  const { t, locale, viewer } = c;
  const k = coownerMessages(locale).services;
  const o = t.services;
  const [requests, offers, settings, homes] = await Promise.all([scopeRequests(ownerScope(viewer)), residentOffers(viewer.organizationId, locale), residentSettings(viewer.organizationId), ownerHomes(viewer)]);
  const today = todayIso();
  const maxDay = addDaysIso(today, MAX_DAYS_AHEAD);
  const of = (kind: string) => offers.filter((x) => x.kind === kind);
  const homeSelect = (
    <label className="block">
      <span className={labelClass}>{o.home}</span>
      <select name="listingId" required className={fieldClass}>
        {homes.map((h) => (
          <option key={h.id} value={h.id}>
            {h.title}
          </option>
        ))}
      </select>
    </label>
  );
  const whenFields = (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block">
        <span className={labelClass}>{k.day}</span>
        <input type="date" name="day" required min={today} max={maxDay} className={fieldClass} />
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
    <OwnerFrame locale={locale} t={t} active="services" here="/proprietaire/services" title={o.title} intro={fill(o.intro, { org: c.organizationName })}>
      <section className="mb-8" aria-labelledby="mine">
        <h2 id="mine" className="mb-3 text-title-s font-semibold">
          {k.mine}
        </h2>
        {requests.length === 0 ? (
          <p className={card}>{k.none}</p>
        ) : (
          <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="owner-my-requests">
            {requests.map((r) => (
              <li key={r.id} data-testid="owner-my-request" data-status={r.status} data-kind={r.kind}>
                <Link href={`/proprietaire/services/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3 hover:bg-surface-2">
                  <span>
                    <span className="block font-semibold">
                      {k.kind[r.kind]} · <bdi>{r.title}</bdi>
                    </span>
                    <span className="block text-caption text-ink-muted">
                      <bdi>{r.lot}</bdi> · {ltr(r.reference, locale)}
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
      {homes.length === 0 ? (
        <p className={`${card} mb-8`}>{o.noHome}</p>
      ) : (
        <div className="mb-8 grid gap-4 lg:grid-cols-2">
          <details className={card} open={requests.length === 0}>
            <summary className="cursor-pointer font-semibold">{k.maintenance.title}</summary>
            <p className="mt-2 text-caption text-ink-muted">{k.maintenance.intro}</p>
            {of("MAINTENANCE").length === 0 ? (
              <p className="mt-2">{k.noOffer}</p>
            ) : (
              <ActionForm action={requestOwnerServiceAction.bind(null, "MAINTENANCE")} submit={k.submit} className="mt-3 space-y-3" testId="owner-maintenance-form">
                {homeSelect}
                <label className="block">
                  <span className={labelClass}>{k.maintenance.category}</span>
                  <select name="offerId" required className={fieldClass}>
                    {of("MAINTENANCE").map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.label}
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
                <p className="text-caption text-ink-muted">{o.payNote}</p>
              </ActionForm>
            )}
          </details>

          <details className={card}>
            <summary className="cursor-pointer font-semibold">{k.gas.title}</summary>
            <p className="mt-2 text-caption text-ink-muted">{k.gas.intro}</p>
            {of("GAS").length === 0 ? (
              <p className="mt-2">{k.noOffer}</p>
            ) : (
              <ActionForm action={requestOwnerServiceAction.bind(null, "GAS")} submit={k.submit} className="mt-3 space-y-3" testId="owner-gas-form">
                {homeSelect}
                <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
                  <label className="block">
                    <span className={labelClass}>{k.gas.type}</span>
                    <select name="offerId" required className={fieldClass}>
                      {of("GAS").map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.label} · {fill(k.unitPrice, { price: ownerAmount(x.priceCents ?? 0, locale) })}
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
                <p className="text-caption text-ink-muted">{o.payNote}</p>
              </ActionForm>
            )}
          </details>

          <details className={card}>
            <summary className="cursor-pointer font-semibold">{k.cleaning.title}</summary>
            <p className="mt-2 text-caption text-ink-muted">{k.cleaning.intro}</p>
            {of("CLEANING").length === 0 ? (
              <p className="mt-2">{k.noOffer}</p>
            ) : (
              <ActionForm action={requestOwnerServiceAction.bind(null, "CLEANING")} submit={k.submit} className="mt-3 space-y-3" testId="owner-cleaning-form">
                {homeSelect}
                <label className="block">
                  <span className={labelClass}>{k.cleaning.package}</span>
                  <select name="offerId" required className={fieldClass}>
                    {of("CLEANING").map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.label} · {fill(k.cleaning.duration, { hours: ((x.durationMinutes ?? 60) / 60).toLocaleString(locale === "en" ? "en" : "fr") })} · {ownerAmount(x.priceCents ?? 0, locale)}
                      </option>
                    ))}
                  </select>
                </label>
                {whenFields}
                <p className="text-caption text-ink-muted">{o.payNote}</p>
              </ActionForm>
            )}
          </details>
        </div>
      )}
    </OwnerFrame>
  );
}
