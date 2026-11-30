"use client";

import { useActionState, useId, useState, useTransition } from "react";
import { acceptRequestAction, completeRequestAction, refuseRequestAction, type PartnerActionState } from "@/app/partenaire/actions";

/** The partner's answer to a request (V2-2): accept, or refuse with a reason; then confirm the service carried out. */

interface T {
  answer: string;
  accept: string;
  refuse: string;
  reason: string;
  reasonHint: string;
  complete: string;
  confirmComplete: string;
}

function Feedback({ state }: { state: PartnerActionState }) {
  if (state.error)
    return (
      <p role="alert" className="rounded-sm border border-error bg-[#fdecea] p-3 text-error">
        {state.error}
      </p>
    );
  if (state.message)
    return (
      <p role="status" className="rounded-sm bg-brand-tint p-3 font-medium text-brand-deep" data-testid="partner-feedback">
        {state.message}
      </p>
    );
  return null;
}

const primary = "inline-flex h-11 items-center rounded-sm bg-brand px-4 font-semibold text-white hover:bg-brand-strong disabled:opacity-60";
const secondary = "inline-flex h-11 items-center rounded-sm border border-ink bg-white px-4 font-semibold text-ink hover:bg-surface-2 disabled:opacity-60";

export function AnswerRequest({ id, canAccept, t }: { id: string; canAccept: boolean; t: T }) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<PartnerActionState>({});
  const [refusal, refuse, refusing] = useActionState<PartnerActionState, FormData>(refuseRequestAction.bind(null, id), {});
  const [open, setOpen] = useState(false);
  const reasonId = useId();
  const hintId = useId();
  return (
    <section className="space-y-3 rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="answer-title" data-testid="partner-answer">
      <h2 id="answer-title" className="text-title-s font-semibold">
        {t.answer}
      </h2>
      <Feedback state={state.error || state.message ? state : refusal} />
      <div className="flex flex-wrap gap-2">
        {canAccept && (
          <button type="button" disabled={pending} className={primary} onClick={() => start(async () => setState(await acceptRequestAction(id)))}>
            {t.accept}
          </button>
        )}
        {!open && (
          <button type="button" className={secondary} onClick={() => setOpen(true)}>
            {t.refuse}
          </button>
        )}
      </div>
      {open && (
        <form action={refuse} className="space-y-2" noValidate>
          <label htmlFor={reasonId} className="block font-medium">
            {t.reason}
          </label>
          <textarea id={reasonId} name="reason" required maxLength={500} rows={3} aria-describedby={hintId} className="w-full rounded-sm border border-ink-faint bg-white p-3 outline-none focus:border-ink focus:ring-1 focus:ring-ink" />
          <p id={hintId} className="text-caption text-ink-muted">
            {t.reasonHint}
          </p>
          <button type="submit" disabled={refusing} className={secondary}>
            {t.refuse}
          </button>
        </form>
      )}
    </section>
  );
}

export function CompleteRequest({ id, t }: { id: string; t: T }) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<PartnerActionState>({});
  return (
    <section className="space-y-3 rounded-lg border border-line bg-white p-4 md:p-6" data-testid="partner-complete">
      <Feedback state={state} />
      <button
        type="button"
        disabled={pending}
        className={primary}
        onClick={() => {
          if (!window.confirm(t.confirmComplete)) return;
          start(async () => setState(await completeRequestAction(id)));
        }}
      >
        {t.complete}
      </button>
    </section>
  );
}
