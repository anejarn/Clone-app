"use client";

import { Mail, MessageCircle, Phone } from "lucide-react";
import { useActionState, useId, useState, useTransition } from "react";
import {
  cancelPaymentAction,
  markSentAction,
  recordPaymentAction,
  setFinalPriceAction,
  setInternalNoteAction,
  setRequestStatusAction,
  type RequestActionState,
} from "@/app/admin/conciergerie/demandes/actions";
import { Feedback } from "@/components/admin/guide/GuideForms";
import { PAYMENT_METHODS } from "@/lib/concierge/catalog";
import type { StaffMessages } from "@/lib/i18n/staff";
import { fill } from "@/lib/i18n/staff/text";
import { CONCIERGE_LIMITS } from "@/lib/concierge/form";
import type { PartnerChannel, ServiceRequestStatus } from "@/lib/generated/prisma/enums";
import { centimesToDirhams } from "@/lib/money";

/** Back-office panels of a guest's service request (Conciergerie → Demandes → une demande). Actions re-check everything. */

const input =
  "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink aria-[invalid=true]:border-error";
const card = "rounded-lg border border-line bg-white p-4 md:p-6";
/** Texts in the member's language, from the page (lib/i18n/staff `concierge.panels`). */
type T = StaffMessages["concierge"]["panels"];
type C = StaffMessages["concierge"];

function useRun() {
  const [pending, start] = useTransition();
  const [state, setState] = useState<RequestActionState>({});
  return { pending, state, run: (fn: () => Promise<RequestActionState>) => start(async () => setState(await fn())) };
}

/**
 * « Envoyer au partenaire »: the prefilled message, its WhatsApp / e-mail / phone links (opened from the associé's own
 * phone or mailbox: no provider is chosen yet), and « Marquer comme transmise » once sent. Opening a link marks it too.
 */
export function SendToPartner(props: {
  requestId: string;
  partnerName: string;
  preferred: PartnerChannel;
  text: string;
  whatsapp: string | null;
  mailto: string | null;
  tel: string | null;
  canSend: boolean;
  sentVia: PartnerChannel | null;
  t: T;
}) {
  const t = props.t;
  const { pending, state, run } = useRun();
  const textId = useId();
  const links: { via: PartnerChannel; href: string | null; label: string; icon: typeof Mail }[] = [
    { via: "WHATSAPP", href: props.whatsapp, label: t.openWhatsapp, icon: MessageCircle },
    { via: "EMAIL", href: props.mailto, label: t.openEmail, icon: Mail },
    { via: "PHONE", href: props.tel, label: t.call, icon: Phone },
  ];
  const available = links.filter((l) => l.href).sort((a, b) => Number(b.via === props.preferred) - Number(a.via === props.preferred));
  return (
    <section className={`${card} space-y-3`} aria-labelledby="send-title" data-testid="send-to-partner">
      <h2 id="send-title" className="text-title-s font-semibold">
        {fill(t.sendTitle, { name: props.partnerName })}
      </h2>
      <Feedback state={state} />
      {!props.canSend ? (
        <p className="text-ink-muted">{t.noLonger}</p>
      ) : (
        <>
          <p className="text-caption text-ink-muted">{t.sendHelp}</p>
          <label htmlFor={textId} className="block text-micro font-medium">
            {t.prefilled}
          </label>
          <textarea id={textId} readOnly value={props.text} rows={10} className="w-full rounded-sm border border-line bg-surface-2 p-3 font-mono text-caption" data-testid="partner-message" />
          <div className="flex flex-wrap gap-2">
            {available.map((l) => (
              <a
                key={l.via}
                href={l.href!}
                target={l.via === "WHATSAPP" ? "_blank" : undefined}
                rel="noreferrer noopener"
                onClick={() => run(() => markSentAction(props.requestId, l.via))}
                className={`inline-flex h-11 items-center gap-2 rounded-sm px-4 font-semibold ${l.via === props.preferred ? "bg-brand text-white hover:bg-brand-strong" : "border border-ink bg-white text-ink hover:bg-surface-2"}`}
              >
                <l.icon className="size-4" aria-hidden="true" />
                {l.label}
              </a>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 border-t border-line-soft pt-3">
            {available.map((l) => (
              <button
                key={l.via}
                type="button"
                disabled={pending}
                onClick={() => run(() => markSentAction(props.requestId, l.via))}
                className="inline-flex h-10 items-center rounded-sm border border-ink bg-white px-4 font-semibold text-ink hover:bg-surface-2 disabled:opacity-60"
              >
                {t.markSent[l.via]}
              </button>
            ))}
          </div>
          {available.length === 0 && <p className="text-error">{t.noContact}</p>}
        </>
      )}
    </section>
  );
}

export function StatusButtons({ requestId, moves, t, statuses }: { requestId: string; moves: ServiceRequestStatus[]; t: T; statuses: C["requestStatus"] }) {
  const moveLabel: Partial<Record<ServiceRequestStatus, string>> = t.moves;
  const { pending, state, run } = useRun();
  if (moves.length === 0) return null;
  return (
    <section className={`${card} space-y-3`} aria-labelledby="status-title">
      <h2 id="status-title" className="text-title-s font-semibold">
        {t.status}
      </h2>
      <Feedback state={state} />
      <div className="flex flex-wrap gap-2">
        {moves.map((to) => (
          <button
            key={to}
            type="button"
            disabled={pending}
            onClick={() => {
              if ((to === "CANCELLED" || to === "REFUSED") && !window.confirm(fill(t.confirmMove, { status: statuses[to] }))) return;
              run(() => setRequestStatusAction(requestId, to));
            }}
            className={`inline-flex h-11 items-center rounded-sm px-4 font-semibold disabled:opacity-60 ${to === "CONFIRMED" || to === "DONE" ? "bg-brand text-white hover:bg-brand-strong" : "border border-ink bg-white text-ink hover:bg-surface-2"}`}
          >
            {moveLabel[to] ?? statuses[to]}
          </button>
        ))}
      </div>
    </section>
  );
}

export function FinalPriceForm({ requestId, saleTotalCents, partnerTotalCents, t }: { requestId: string; saleTotalCents: number | null; partnerTotalCents: number | null; t: T }) {
  const [state, action, pending] = useActionState<RequestActionState, FormData>(setFinalPriceAction.bind(null, requestId), {});
  const saleId = useId();
  const partnerId = useId();
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} noValidate className={`${card} space-y-3`} data-testid="final-price-form">
      <h2 className="text-title-s font-semibold">{t.finalPrice}</h2>
      <p className="text-caption text-ink-muted">{t.finalPriceHelp}</p>
      <Feedback state={state} />
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label htmlFor={saleId} className="mb-1 block text-micro font-medium">
            {t.saleTotal}
          </label>
          <input id={saleId} name="saleTotal" inputMode="decimal" aria-invalid={e.saleTotal ? true : undefined} defaultValue={state.values?.saleTotal ?? (saleTotalCents === null ? "" : centimesToDirhams(saleTotalCents))} className={input} />
          {e.saleTotal && <p className="mt-1 text-caption text-error">{e.saleTotal}</p>}
        </div>
        <div>
          <label htmlFor={partnerId} className="mb-1 block text-micro font-medium">
            {t.partnerTotal}
          </label>
          <input id={partnerId} name="partnerTotal" inputMode="decimal" aria-invalid={e.partnerTotal ? true : undefined} defaultValue={state.values?.partnerTotal ?? (partnerTotalCents === null ? "" : centimesToDirhams(partnerTotalCents))} className={input} />
          {e.partnerTotal && <p className="mt-1 text-caption text-error">{e.partnerTotal}</p>}
        </div>
      </div>
      <button type="submit" disabled={pending} className="inline-flex h-10 items-center rounded-sm bg-ink px-4 font-semibold text-white hover:bg-black disabled:opacity-60">
        {t.saveFinalPrice}
      </button>
    </form>
  );
}

export function PaymentForm({ requestId, canRecord, canCancel, t, methods }: { requestId: string; canRecord: boolean; canCancel: boolean; t: T; methods: C["payment"] }) {
  const [state, action, pending] = useActionState<RequestActionState, FormData>(recordPaymentAction.bind(null, requestId), {});
  const cancel = useRun();
  const id = useId();
  return (
    <section className={`${card} space-y-3`} aria-labelledby="payment-title" data-testid="payment-form">
      <h2 id="payment-title" className="text-title-s font-semibold">
        {t.payment}
      </h2>
      <p className="text-caption text-ink-muted">{t.paymentHelp}</p>
      <Feedback state={cancel.state.error || cancel.state.message ? cancel.state : state} />
      {canRecord && (
        <form action={action} className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor={id} className="mb-1 block text-micro font-medium">
              {t.method}
            </label>
            <select id={id} name="method" defaultValue="CASH" className={input}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {methods[m]}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" disabled={pending} className="inline-flex h-11 items-center rounded-sm bg-brand px-4 font-semibold text-white hover:bg-brand-strong disabled:opacity-60">
            {t.recordPayment}
          </button>
        </form>
      )}
      {canCancel && (
        <button
          type="button"
          disabled={cancel.pending}
          onClick={() => {
            if (window.confirm(t.confirmRemovePayment)) cancel.run(() => cancelPaymentAction(requestId));
          }}
          className="inline-flex h-10 items-center rounded-sm border border-ink bg-white px-4 font-semibold text-ink hover:bg-surface-2"
        >
          {t.removePayment}
        </button>
      )}
      {!canRecord && !canCancel && <p className="text-ink-muted">{t.paymentLater}</p>}
    </section>
  );
}

export function InternalNoteForm({ requestId, note, t }: { requestId: string; note: string; t: T }) {
  const [state, action, pending] = useActionState<RequestActionState, FormData>(setInternalNoteAction.bind(null, requestId), {});
  const id = useId();
  return (
    <form action={action} className={`${card} space-y-3`}>
      <label htmlFor={id} className="block text-title-s font-semibold">
        {t.note}
      </label>
      <Feedback state={state} />
      <textarea id={id} name="internalNote" rows={3} maxLength={CONCIERGE_LIMITS.internalNote} defaultValue={note} className="w-full rounded-sm border border-ink-faint bg-white px-3 py-2" />
      <button type="submit" disabled={pending} className="inline-flex h-10 items-center rounded-sm bg-ink px-4 font-semibold text-white hover:bg-black disabled:opacity-60">
        {t.saveNote}
      </button>
    </form>
  );
}
