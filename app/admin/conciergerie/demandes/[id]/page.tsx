import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { FinalPriceForm, InternalNoteForm, PartnerPortalRequest, PaymentForm, SendToPartner, StatusButtons } from "@/components/admin/concierge/RequestPanels";
import { RequestStatusBadge } from "@/components/admin/concierge/RequestStatusBadge";
import { AuditList } from "@/components/admin/users/AuditList";
import { matchLocale } from "@/lib/i18n/locales";
import { fill, staffDate, staffDateTime, staffMad, staffMessages, staffNumber } from "@/lib/i18n/staff";
import { isolate } from "@/lib/i18n/staff/text";
import { bpsToPercent } from "@/lib/money";
import { formatTimeOfDay } from "@/lib/operations/schedule";
import { recentAudit } from "@/lib/server/audit";
import { requireAdminPage } from "@/lib/server/authz";
import { getRequest } from "@/lib/server/concierge/requests";
import { ID_RE } from "@/lib/server/schemas";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Demande de service");


/** One guest request (associés): what was asked, the price snapshot and margin, sending to the partner, status, payment. */
export default function Page({ params }: PageProps<"/admin/conciergerie/demandes/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

function Row({ label, children, testId }: { label: string; children: React.ReactNode; testId?: string }) {
  return (
    <div className="flex justify-between gap-4 py-1.5">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-end font-medium" data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAdminPage("/admin/conciergerie/demandes");
  const { id } = await params;
  // Another organization's request: not found, like an unknown one.
  const r = ID_RE.test(id) ? await getRequest(access, id) : null;
  if (!r) notFound();
  const audit = await recentAudit(access.organizationId, { targetId: r.id });
  const locale = matchLocale(r.guestLocale);
  const sl = access.user.locale ?? "fr";
  const st = staffMessages(sl);
  const c = st.concierge;
  const x = c.request;
  const p = c.panels;
  const day = (iso: string) => staffDate(new Date(`${iso}T00:00:00Z`), sl);
  const dt = (iso: string) => staffDateTime(new Date(iso), sl);
  const formatMad = (n: number) => staffMad(n, sl);
  const time = (m: number) => isolate(formatTimeOfDay(m), sl);

  return (
    <AdminPage title={fill(x.title, { title: r.title, ref: isolate(r.reference, sl) })} locale={sl}>
      <p className="mb-4">
        <Link href="/admin/conciergerie/demandes" className="font-semibold underline underline-offset-2">
          {x.back}
        </Link>
      </p>
      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-6">
          <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="req-title">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 id="req-title" className="text-title-s font-semibold">
                {x.theRequest}
              </h2>
              <RequestStatusBadge status={r.status} label={c.requestStatus[r.status]} />
            </div>
            <dl className="divide-y divide-line-soft">
              <Row label={x.service}>
                {r.title} ({c.category[r.category]}, {c.pricing[r.pricingModel].toLowerCase()})
              </Row>
              <Row label={x.date} testId="request-when">
                {fill(c.requests.when, { date: day(r.serviceDate), time: time(r.startMinutes) })}
              </Row>
              <Row label={x.persons}>{r.persons}</Row>
              {r.pricingModel !== "PER_PERSON" && <Row label={c.quantity[r.pricingModel]}>{r.quantity}</Row>}
              {r.options.length > 0 && <Row label={x.options}>{r.options.map((o) => o.label).join(", ")}</Row>}
              <Row label={x.guest}>
                <Link href={`/admin/reservations/${r.booking.id}`} className="underline underline-offset-2">
                  {r.booking.guestName ?? st.common.guest}
                </Link>{" "}
                · {r.booking.listing.title}
                {fill(x.stay, { from: day(r.booking.checkIn), to: day(r.booking.checkOut) })}
              </Row>
              <Row label={x.phone}>
                <a href={`tel:${r.contactPhone.replace(/[^\d+]/g, "")}`} dir="ltr" className="underline underline-offset-2">
                  {r.contactPhone}
                </a>
              </Row>
              <Row label={x.language}>{locale ? st.messaging.languages[locale] : r.guestLocale}</Row>
              {r.guestNote && <Row label={x.guestNote}>{r.guestNote}</Row>}
              {r.adjustment && (
                <Row label={x.adjustment} testId="request-adjustment">
                  {fill(c.adjustmentAt[r.adjustment.kind], { time: time(r.startMinutes) })}
                  {r.adjustment.stillFits === true && <span className="block text-caption text-ink-muted">{x.stillFits}</span>}
                  {r.adjustment.stillFits === false && <span className="block text-caption font-semibold text-error">{fill(x.noLongerFits, { reason: r.adjustment.reasonCode ? c.feasibility[r.adjustment.reasonCode] : (r.adjustment.reason ?? "") })}</span>}
                </Row>
              )}
              {r.upsell && (
                <Row label={x.upsell} testId="request-upsell">
                  {fill(x.upsellLine, { moment: c.moment[r.upsell.trigger], via: r.upsell.via === "MESSAGE" ? x.viaMessage : x.viaGuide })}
                </Row>
              )}
              <Row label={x.received}>{dt(r.createdAt)}</Row>
              {r.sentAt && (
                <Row label={x.sent}>
                  {dt(r.sentAt)} ({c.partnerChannel[r.sentVia!]})
                </Row>
              )}
            </dl>
          </section>
          <SendToPartner
            requestId={r.id}
            partnerName={r.partner.name}
            preferred={r.partnerContact.preferredChannel}
            text={r.send.text}
            whatsapp={r.send.whatsapp}
            mailto={r.send.mailto}
            tel={r.send.tel}
            canSend={r.can.send}
            sentVia={r.sentVia}
            t={p}
          />
          <PartnerPortalRequest
            requestId={r.id}
            partnerId={r.partner.id}
            partnerName={r.partner.name}
            accounts={r.portal.accounts}
            canSend={r.can.send}
            guestPhoneShared={r.portal.guestPhoneShared}
            refusalReason={r.portal.refusalReason}
            canMarkPaid={r.portal.canMarkPaid}
            paidOn={r.portal.partnerPaidAt && dt(r.portal.partnerPaidAt)}
            t={c.portal}
          />
          <StatusButtons requestId={r.id} moves={r.can.moves} t={p} statuses={c.requestStatus} />
          <section aria-labelledby="journal-title">
            <h2 id="journal-title" className="mb-3 text-title-s font-semibold">
              {x.journal}
            </h2>
            <AuditList entries={audit} locale={sl} />
          </section>
        </div>
        <div className="space-y-6">
          <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="price-title" data-testid="request-price">
            <h2 id="price-title" className="mb-3 text-title-s font-semibold">
              {r.priceAdjusted ? x.priceFixed : x.priceAtRequest}
            </h2>
            <dl className="divide-y divide-line-soft">
              {r.unitSaleCents !== null && <Row label={x.unitPrice}>{fill(x.withPartner, { sale: formatMad(r.unitSaleCents), partner: formatMad(r.unitPartnerCents ?? 0) })}</Row>}
              {r.options.map((o) => (
                <Row key={o.id} label={fill(x.option, { label: o.label })}>
                  {fill(x.withPartner, { sale: formatMad(o.saleCents), partner: formatMad(o.partnerCents) })}
                  {o.perUnit ? x.perUnit : ""}
                </Row>
              ))}
              <Row label={x.guestTotal} testId="request-sale-total">
                {r.saleTotalCents === null ? x.quoteToSet : formatMad(r.saleTotalCents)}
              </Row>
              <Row label={x.partnerTotal}>{r.partnerTotalCents === null ? "—" : formatMad(r.partnerTotalCents)}</Row>
              <Row label={x.margin} testId="request-margin">
                {r.marginCents === null ? "—" : `${formatMad(r.marginCents)}${r.marginBps === null ? "" : ` (${staffNumber(`${bpsToPercent(r.marginBps)} %`, sl)})`}`}
              </Row>
              {r.paidAt && (
                <Row label={x.paid} testId="request-paid">
                  {dt(r.paidAt)} · {c.payment[r.paymentMethod!]}
                </Row>
              )}
            </dl>
          </section>
          {r.can.editPrice && <FinalPriceForm requestId={r.id} saleTotalCents={r.saleTotalCents} partnerTotalCents={r.partnerTotalCents} t={p} />}
          <PaymentForm requestId={r.id} canRecord={r.can.recordPayment} canCancel={r.can.cancelPayment} t={p} methods={c.payment} />
          <InternalNoteForm requestId={r.id} note={r.internalNote} t={p} />
        </div>
      </div>
    </AdminPage>
  );
}
