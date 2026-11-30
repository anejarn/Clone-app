import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { card, PartnerFallback, PartnerFrame } from "@/components/partner/PartnerFrame";
import { AnswerRequest, CompleteRequest } from "@/components/partner/RequestActions";
import { ltr, ownerAmount, ownerDate, ownerInstantDate } from "@/lib/i18n/bidi";
import { fill } from "@/lib/i18n/partner";
import { formatTimeOfDay } from "@/lib/operations/schedule";
import { partnerContext } from "@/lib/server/partner/context";
import { partnerRequest } from "@/lib/server/partner/portal";
import { ID_RE } from "@/lib/server/schemas";

export const metadata: Metadata = { title: "Demande" };

/**
 * One request assigned to the partner (V2-2): what to deliver (service, when, meeting point, people, options, the
 * guest's first name and note), the partner's amount and its payment; accept / refuse, then confirm it was carried
 * out. Another partner's or organization's request, or an unknown id, is « introuvable » (the same page).
 */
export default function Page({ params }: PageProps<"/partenaire/demandes/[id]">) {
  return (
    <Suspense fallback={<PartnerFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const here = `/partenaire/demandes/${ID_RE.test(id) ? id : ""}`;
  const { viewer, locale, t, organizationName } = await partnerContext(here);
  const r = ID_RE.test(id) ? await partnerRequest(viewer, id, locale) : null;
  const back = (
    <p className="mb-4">
      <Link href="/partenaire" className="font-semibold underline underline-offset-2">
        {t.request.back}
      </Link>
    </p>
  );
  if (!r) {
    return (
      <PartnerFrame locale={locale} t={t} active="requests" here="/partenaire" title={t.request.notFound}>
        {back}
        <p className={card} data-testid="partner-request-not-found">
          {t.request.notFoundText}
        </p>
      </PartnerFrame>
    );
  }
  const x = t.request;
  const timeline = [
    r.sentAt && fill(x.sentAt, { date: ownerInstantDate(r.sentAt, locale) }),
    r.confirmedAt && fill(x.confirmedAt, { date: ownerInstantDate(r.confirmedAt, locale) }),
    r.doneAt && fill(x.doneAt, { date: ownerInstantDate(r.doneAt, locale) }),
    r.refusedAt && fill(x.refusedAt, { date: ownerInstantDate(r.refusedAt, locale) }),
    r.cancelledAt && fill(x.cancelledAt, { date: ownerInstantDate(r.cancelledAt, locale) }),
  ].filter((s): s is string => !!s);
  const actionTexts = { answer: x.answer, accept: x.accept, refuse: x.refuse, reason: x.reason, reasonHint: fill(x.reasonHint, { org: organizationName }), complete: x.complete, confirmComplete: x.confirmComplete };
  return (
    <PartnerFrame locale={locale} t={t} active="requests" here={here} title={r.title} intro={`${t.category[r.category]} · ${fill(x.ref, { ref: ltr(r.reference, locale) })}`}>
      {back}
      <div className="grid max-w-3xl gap-6">
        <section className={card} aria-label={r.title}>
          <p className="mb-3">
            <span className="inline-flex rounded-pill bg-surface-3 px-3 py-1 text-caption font-semibold" data-testid="partner-status">
              {t.status[r.status]}
            </span>
          </p>
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-caption text-ink-muted">{x.when}</dt>
              <dd className="font-semibold" data-testid="partner-when">
                {ownerDate(r.serviceDate, locale)} · {ltr(formatTimeOfDay(r.startMinutes), locale)}
              </dd>
            </div>
            <div>
              <dt className="text-caption text-ink-muted">{x.persons}</dt>
              <dd className="font-semibold">{r.persons}</dd>
            </div>
            {r.pricingModel !== "PER_PERSON" && (
              <div>
                <dt className="text-caption text-ink-muted">{x.quantity}</dt>
                <dd className="font-semibold">{r.quantity}</dd>
              </div>
            )}
            <div className="sm:col-span-2">
              <dt className="text-caption text-ink-muted">{x.place}</dt>
              <dd className="font-semibold" data-testid="partner-place">
                {r.meetingPoint.address}
                {r.meetingPoint.address.includes(r.meetingPoint.placeName) ? "" : `, ${r.meetingPoint.placeName}`}, {r.meetingPoint.city}
              </dd>
            </div>
            {r.options.length > 0 && (
              <div className="sm:col-span-2">
                <dt className="text-caption text-ink-muted">{x.options}</dt>
                <dd>{r.options.join(", ")}</dd>
              </div>
            )}
            <div>
              <dt className="text-caption text-ink-muted">{x.guest}</dt>
              <dd className="font-semibold" data-testid="partner-guest">
                {r.guestFirstName ?? "—"}
              </dd>
            </div>
            {r.guestPhone ? (
              <div>
                <dt className="text-caption text-ink-muted">{x.guestPhone}</dt>
                <dd className="font-semibold">
                  <a href={`tel:${r.guestPhone.replace(/[^\d+]/g, "")}`} className="underline">
                    {ltr(r.guestPhone, locale)}
                  </a>
                </dd>
              </div>
            ) : (
              <div className="sm:col-span-2">
                <dt className="sr-only">{x.guestPhone}</dt>
                <dd className="text-caption text-ink-muted">{fill(x.noContact, { org: organizationName })}</dd>
              </div>
            )}
            {r.guestNote && (
              <div className="sm:col-span-2">
                <dt className="text-caption text-ink-muted">{x.note}</dt>
                <dd className="whitespace-pre-line">{r.guestNote}</dd>
              </div>
            )}
            <div className="sm:col-span-2">
              <dt className="text-caption text-ink-muted">{x.amount}</dt>
              <dd className="text-title-s font-semibold" data-testid="partner-amount">
                {r.partnerTotalCents === null ? fill(x.toQuote, { org: organizationName }) : ownerAmount(r.partnerTotalCents, locale)}
              </dd>
              {r.status === "DONE" && (
                <dd className="text-caption text-ink-muted" data-testid="partner-paid">
                  {r.partnerPaidAt ? fill(x.paid, { date: ownerInstantDate(r.partnerPaidAt, locale) }) : x.unpaid}
                </dd>
              )}
            </div>
          </dl>
        </section>
        {r.awaitingPrice && <p className={card}>{fill(x.awaitingPrice, { org: organizationName })}</p>}
        {r.can.refuse && <AnswerRequest id={r.id} canAccept={r.can.accept} t={actionTexts} />}
        {r.can.complete && <CompleteRequest id={r.id} t={actionTexts} />}
        <section className={card} aria-labelledby="timeline">
          <h2 id="timeline" className="mb-2 text-title-s font-semibold">
            {x.timeline}
          </h2>
          <ul className="space-y-1 text-caption" data-testid="partner-timeline">
            {timeline.map((s) => (
              <li key={s}>{s}</li>
            ))}
            {r.refusalReason && <li>{fill(x.refusalReason, { reason: r.refusalReason })}</li>}
          </ul>
        </section>
      </div>
    </PartnerFrame>
  );
}
