import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { card, OwnerFallback, OwnerFrame } from "@/components/owner/OwnerFrame";
import { ActionForm } from "@/components/quality/ActionForm";
import { ltr, ownerAmount, ownerDate } from "@/lib/i18n/bidi";
import { coownerMessages, fill } from "@/lib/i18n/coowner";
import { ownerContext } from "@/lib/server/owner/context";
import { ownerScope } from "@/lib/server/resident/common";
import { scopeRequest } from "@/lib/server/resident/views";
import { answerOwnerQuoteAction, cancelOwnerServiceAction } from "../actions";

export const metadata: Metadata = { title: "Demande" };

/**
 * One of the owner's requests for a home the organization manages (V2 completion): status, devis to accept or refuse,
 * schedule, how it is settled (directly, or deducted from the next statement), report with photos once done.
 */
export default function Page(props: PageProps<"/proprietaire/services/[requestId]">) {
  return (
    <Suspense fallback={<OwnerFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/proprietaire/services/[requestId]">) {
  const { requestId } = await params;
  const here = `/proprietaire/services/${requestId}`;
  const c = await ownerContext(here);
  const { t, locale } = c;
  const k = coownerMessages(locale).services;
  const o = t.services;
  const r = await scopeRequest(ownerScope(c.viewer), requestId);
  if (!r) {
    return (
      <OwnerFrame locale={locale} t={t} active="services" here={here} title={k.detail.notFound}>
        <Link href="/proprietaire/services" className="underline">
          {k.detail.back}
        </Link>
      </OwnerFrame>
    );
  }
  const photo = (pid: string) => `/proprietaire/services/${r.id}/photos/${pid}`;
  const current = r.quotes.find((q) => q.status === "SENT" || q.status === "ACCEPTED");
  const older = r.quotes.filter((q) => q !== current);
  return (
    <OwnerFrame locale={locale} t={t} active="services" here={here} title={r.title} intro={`${k.kind[r.kind]} · ${r.lot}`}>
      <Link href="/proprietaire/services" className="mb-4 inline-block underline">
        {k.detail.back}
      </Link>
      <section className={`${card} mb-6`}>
        <p className="text-title-s font-semibold" data-testid="owner-service-request-status">
          {k.status[r.status]}
        </p>
        <p className="text-caption text-ink-muted">
          {fill(k.detail.ref, { ref: ltr(r.reference, locale) })} · {fill(k.detail.asked, { date: ownerDate(r.createdAt.slice(0, 10), locale) })}
        </p>
        {r.serviceDate && r.status !== "DONE" && r.status !== "CANCELLED" && <p className="mt-1">{fill(k.detail.planned, { date: ownerDate(r.serviceDate, locale), window: ltr(r.window ?? "", locale) })}</p>}
        {r.doneAt && <p className="mt-1">{fill(k.detail.done, { date: ownerDate(r.doneAt.slice(0, 10), locale) })}</p>}
        {r.saleTotalCents !== null && r.status !== "QUOTED" && <p className="mt-1">{fill(k.detail.amount, { amount: ownerAmount(r.saleTotalCents, locale) })}</p>}
        {r.paidAt ? (
          <p className="mt-1 text-caption" data-testid="owner-service-paid">
            {fill(k.detail.paid, { date: ownerDate(r.paidAt.slice(0, 10), locale) })}
          </p>
        ) : r.statement ? (
          <p className="mt-1 text-caption" data-testid="owner-service-statement" data-state={r.statement}>
            {o.statement[r.statement]}{" "}
            {r.statement === "PENDING_APPROVAL" && (
              <Link href="/proprietaire/mandat" className="font-semibold underline">
                {t.nav.mandate}
              </Link>
            )}
          </p>
        ) : (
          r.status === "DONE" && (
            <p className="mt-1 text-caption" data-testid="owner-service-direct">
              {o.direct}
            </p>
          )
        )}
        {r.cancelReason && <p className="mt-1 text-caption">{fill(k.detail.cancelReason, { reason: r.cancelReason })}</p>}
        {r.status === "DONE" && (
          <p className="mt-3">
            <a href={`/proprietaire/services/${r.id}/rapport`} target="_blank" rel="noopener" className="font-semibold underline" data-testid="owner-service-report-link">
              {k.detail.reportPdf}
            </a>
          </p>
        )}
      </section>

      {current && (
        <section className={`${card} mb-6`} aria-labelledby="quote" data-testid="owner-service-quote-view">
          <h2 id="quote" className="text-title-s font-semibold">
            {fill(k.detail.quote, { n: current.number })} · {k.detail.quoteStatus[current.status]}
          </h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[320px] text-caption">
              <thead>
                <tr className="text-ink-muted">
                  <th className="pb-1 text-start font-medium">{k.detail.line}</th>
                  <th className="pb-1 text-end font-medium">{k.detail.qty}</th>
                  <th className="pb-1 text-end font-medium">{k.detail.unit}</th>
                  <th className="pb-1 text-end font-medium">{k.detail.total}</th>
                </tr>
              </thead>
              <tbody>
                {current.lines.map((l, i) => (
                  <tr key={i} className="border-t border-line-soft">
                    <td className="py-1">
                      <bdi>{l.label}</bdi>
                    </td>
                    <td className="py-1 text-end">{l.quantity}</td>
                    <td className="py-1 text-end whitespace-nowrap">{ownerAmount(l.unitCents, locale)}</td>
                    <td className="py-1 text-end whitespace-nowrap">{ownerAmount(l.totalCents, locale)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line font-semibold">
                  <td className="py-1" colSpan={3}>
                    {k.detail.total}
                  </td>
                  <td className="py-1 text-end whitespace-nowrap" data-testid="owner-service-quote-total">
                    {ownerAmount(current.totalCents, locale)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          {current.note && <p className="mt-2 whitespace-pre-line text-caption">{current.note}</p>}
          <p className="mt-2 text-caption text-ink-muted">{fill(k.detail.quoteValid, { date: ownerDate(current.validUntil, locale) })}</p>
          {current.expired && <p className="mt-2 text-caption text-error">{k.detail.quoteExpired}</p>}
          {current.answerable && (
            <div className="mt-3 flex flex-wrap gap-3">
              <ActionForm action={answerOwnerQuoteAction.bind(null, r.id, current.id, true)} submit={k.detail.accept} variant="primary" confirmText={k.detail.confirmAccept} testId="owner-service-accept-quote" />
              <ActionForm action={answerOwnerQuoteAction.bind(null, r.id, current.id, false)} submit={k.detail.decline} variant="outline" testId="owner-service-decline-quote" />
            </div>
          )}
        </section>
      )}

      {(r.description || r.requestPhotos.length > 0) && (
        <section className={`${card} mb-6`} aria-labelledby="asked">
          <h2 id="asked" className="text-title-s font-semibold">
            {k.detail.description}
          </h2>
          {r.description && <p className="mt-2 whitespace-pre-line">{r.description}</p>}
          {r.requestPhotos.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label={k.detail.photos}>
              {r.requestPhotos.map((p) => (
                <li key={p}>
                  <a href={photo(p)} target="_blank" rel="noopener">
                    {/* eslint-disable-next-line @next/next/no-img-element -- private file served by the portal's route */}
                    <img src={photo(p)} alt={k.detail.photos} className="size-24 rounded-sm object-cover" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {r.status === "DONE" && (
        <section className={`${card} mb-6`} aria-labelledby="report" data-testid="owner-service-report">
          {r.checklist.length > 0 && (
            <>
              <h2 id="report" className="text-title-s font-semibold">
                {k.detail.checklist}
              </h2>
              <ul className="mt-2 space-y-1">
                {r.checklist.map((i, n) => (
                  <li key={n} className="flex gap-2">
                    <span aria-hidden="true">{i.checked ? "✓" : "–"}</span>
                    <span>{i.label}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {r.workNote && (
            <>
              <h2 className="mt-4 text-title-s font-semibold">{k.detail.observations}</h2>
              <p className="mt-1 whitespace-pre-line" data-testid="owner-service-work-note">
                {r.workNote}
              </p>
            </>
          )}
          {r.workPhotos.length > 0 && (
            <>
              <h2 className="mt-4 text-title-s font-semibold">{k.detail.workPhotos}</h2>
              <ul className="mt-2 flex flex-wrap gap-2" data-testid="owner-service-work-photos">
                {r.workPhotos.map((p) => (
                  <li key={p}>
                    <a href={photo(p)} target="_blank" rel="noopener">
                      {/* eslint-disable-next-line @next/next/no-img-element -- private file served by the portal's route */}
                      <img src={photo(p)} alt={k.detail.workPhotos} className="size-28 rounded-sm object-cover" />
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {older.length > 0 && (
        <section className={`${card} mb-6`} aria-labelledby="older">
          <h2 id="older" className="text-title-s font-semibold">
            {k.detail.history}
          </h2>
          <ul className="mt-2 text-caption">
            {older.map((q) => (
              <li key={q.id}>
                {fill(k.detail.quote, { n: q.number })} · {ownerAmount(q.totalCents, locale)} · {k.detail.quoteStatus[q.status]}
              </li>
            ))}
          </ul>
        </section>
      )}

      {r.canCancel && <ActionForm action={cancelOwnerServiceAction.bind(null, r.id)} submit={k.detail.cancel} variant="outline" confirmText={k.detail.confirmCancel} testId="owner-service-cancel" />}
      {r.tooLateToCancel && <p className="text-caption text-ink-muted">{k.detail.cannotCancel}</p>}
    </OwnerFrame>
  );
}
