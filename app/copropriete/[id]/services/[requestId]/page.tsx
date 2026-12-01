import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { card, CoownerFallback, CoownerFrame } from "@/components/coowner/CoownerFrame";
import { ActionForm } from "@/components/quality/ActionForm";
import { ltr, ownerAmount, ownerDate } from "@/lib/i18n/bidi";
import { fill } from "@/lib/i18n/coowner";
import { myRequest } from "@/lib/server/resident/views";
import { coownerContext, frameOf } from "@/lib/server/syndic/context";
import { answerQuoteAction, cancelServiceAction, payResidentAction } from "../../../actions";
import { PayButton } from "@/components/payments/PayButton";
import { paymentsAvailability } from "@/lib/server/payments/settings";
import { db } from "@/lib/server/db";

export const metadata: Metadata = { title: "Demande" };

/** One of the resident's requests (V2-6): status, devis to accept or refuse, schedule, report with photos once done. */
export default function Page(props: PageProps<"/copropriete/[id]/services/[requestId]">) {
  return (
    <Suspense fallback={<CoownerFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/copropriete/[id]/services/[requestId]">) {
  const { id, requestId } = await params;
  const here = `/copropriete/${id}/services/${requestId}`;
  const c = await coownerContext(here, id);
  const { t, locale } = c;
  const k = t.services;
  const r = await myRequest(c.viewer, id, requestId);
  if (!r) {
    return (
      <CoownerFrame {...frameOf(c)} active="services" here={here} title={k.detail.notFound}>
        <Link href={`/copropriete/${id}/services`} className="underline">
          {k.detail.back}
        </Link>
      </CoownerFrame>
    );
  }
  // V2-1: online payment once the price is agreed (devis accepted, or the catalogue's), while unpaid.
  const [av, method] = await Promise.all([paymentsAvailability(c.viewer.organizationId), db.residentRequest.findFirst({ where: { id: r.id, organizationId: c.viewer.organizationId }, select: { paymentMethod: true } })]);
  const payable = av.online && av.settings.residentEnabled && !r.paidAt && r.saleTotalCents !== null && r.saleTotalCents > 0 && ["ACCEPTED", "SCHEDULED", "DONE"].includes(r.status);
  const photo = (pid: string) => `/copropriete/${id}/services/${r.id}/photos/${pid}`;
  const current = r.quotes.find((q) => q.status === "SENT" || q.status === "ACCEPTED");
  const older = r.quotes.filter((q) => q !== current);
  return (
    <CoownerFrame {...frameOf(c)} active="services" here={here} title={r.title} intro={`${k.kind[r.kind]} · ${r.lot}`}>
      <Link href={`/copropriete/${id}/services`} className="mb-4 inline-block underline">
        {k.detail.back}
      </Link>
      <section className={`${card} mb-6`}>
        <p className="text-title-s font-semibold" data-testid="resident-request-status">
          {k.status[r.status]}
        </p>
        <p className="text-caption text-ink-muted">
          {fill(k.detail.ref, { ref: ltr(r.reference, locale) })} · {fill(k.detail.asked, { date: ownerDate(r.createdAt.slice(0, 10), locale) })}
        </p>
        {r.serviceDate && r.status !== "DONE" && r.status !== "CANCELLED" && <p className="mt-1">{fill(k.detail.planned, { date: ownerDate(r.serviceDate, locale), window: ltr(r.window ?? "", locale) })}</p>}
        {r.doneAt && <p className="mt-1">{fill(k.detail.done, { date: ownerDate(r.doneAt.slice(0, 10), locale) })}</p>}
        {r.saleTotalCents !== null && r.status !== "QUOTED" && <p className="mt-1">{fill(k.detail.amount, { amount: ownerAmount(r.saleTotalCents, locale) })}</p>}
        {(r.status === "DONE" || r.paidAt) && (
          <p className="mt-1 text-caption" data-testid="resident-paid">
            {r.paidAt ? fill(method?.paymentMethod === "ONLINE" ? k.detail.paidOnline : k.detail.paid, { date: ownerDate(r.paidAt.slice(0, 10), locale) }) : payable ? null : k.detail.unpaid}
          </p>
        )}
        {payable && (
          <div className="mt-3">
            <PayButton action={payResidentAction.bind(null, id, r.id)} label={fill(k.detail.payOnline, { amount: ownerAmount(r.saleTotalCents!, locale) })} pendingLabel={k.detail.paying} failed={k.detail.payFailed} testId="resident-pay" />
          </div>
        )}
        {r.cancelReason && <p className="mt-1 text-caption">{fill(k.detail.cancelReason, { reason: r.cancelReason })}</p>}
        {r.status === "DONE" && (
          <p className="mt-3">
            <a href={`/copropriete/${id}/services/${r.id}/rapport`} target="_blank" rel="noopener" className="font-semibold underline" data-testid="resident-report-link">
              {k.detail.reportPdf}
            </a>
          </p>
        )}
      </section>

      {current && (
        <section className={`${card} mb-6`} aria-labelledby="quote" data-testid="resident-quote-view">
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
                  <td className="py-1 text-end whitespace-nowrap" data-testid="resident-quote-total">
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
              <ActionForm action={answerQuoteAction.bind(null, id, r.id, current.id, true)} submit={k.detail.accept} variant="primary" confirmText={k.detail.confirmAccept} testId="resident-accept-quote" />
              <ActionForm action={answerQuoteAction.bind(null, id, r.id, current.id, false)} submit={k.detail.decline} variant="outline" testId="resident-decline-quote" />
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
        <section className={`${card} mb-6`} aria-labelledby="report" data-testid="resident-report">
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
              <p className="mt-1 whitespace-pre-line" data-testid="resident-work-note">
                {r.workNote}
              </p>
            </>
          )}
          {r.workPhotos.length > 0 && (
            <>
              <h2 className="mt-4 text-title-s font-semibold">{k.detail.workPhotos}</h2>
              <ul className="mt-2 flex flex-wrap gap-2" data-testid="resident-work-photos">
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

      {r.canCancel && <ActionForm action={cancelServiceAction.bind(null, id, r.id)} submit={k.detail.cancel} variant="outline" confirmText={k.detail.confirmCancel} testId="resident-cancel" />}
      {r.tooLateToCancel && <p className="text-caption text-ink-muted">{k.detail.cannotCancel}</p>}
    </CoownerFrame>
  );
}
