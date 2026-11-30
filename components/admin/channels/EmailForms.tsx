"use client";

import { Check, Mail, RefreshCw, Trash2, Upload } from "lucide-react";
import Link from "next/link";
import { useActionState, useId, useState, useTransition } from "react";
import {
  applyEmailAction,
  createBookingFromEmailAction,
  dropEmailAction,
  ignoreEmailAction,
  issueInboundAddressAction,
  markPriceReminderDoneAction,
  revokeInboundAddressAction,
  type EmailActionState,
} from "@/app/admin/synchronisation/email-actions";
import { CopyButton } from "@/components/guide/CopyButton";
import type { StaffMessages } from "@/lib/i18n/staff";
import { fill } from "@/lib/i18n/staff/text";
import { Button } from "@/components/ui/Button";

/**
 * Back-office forms of the booking e-mails and price reminders (Lot 7b). The server actions re-check everything. Texts
 * in the member's language, from the page (lib/i18n/staff `sync.emailForms`).
 */
type T = StaffMessages["sync"]["emailForms"];

const input =
  "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 text-body outline-none focus:border-ink focus:ring-1 focus:ring-ink aria-[invalid=true]:border-error";

function Feedback({ state, t }: { state: EmailActionState; t: T }) {
  return (
    <>
      {state.error && (
        <p role="alert" className="rounded-sm border border-error bg-[#fdecea] p-3 text-error">
          {state.error}
        </p>
      )}
      {state.message && (
        <p role="status" className="rounded-sm bg-brand-tint p-3 font-medium text-brand-deep">
          {state.message}
          {state.bookingId && (
            <>
              {" "}
              <Link href={`/admin/reservations/${state.bookingId}`} className="underline underline-offset-2">
                {t.seeBooking}
              </Link>
            </>
          )}
        </p>
      )}
    </>
  );
}

function useAction() {
  const [state, setState] = useState<EmailActionState>({});
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<EmailActionState>) => start(async () => setState(await fn()));
  return { state, pending, run };
}

export function DropEmailForm({ t }: { t: T }) {
  const id = useId();
  const [state, action, pending] = useActionState(dropEmailAction, {});
  return (
    <form action={action} className="rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby={`${id}-t`} data-testid="drop-email">
      <h2 id={`${id}-t`} className="flex items-center gap-2 text-title-s font-semibold">
        <Upload className="size-5" aria-hidden="true" />
        {t.drop}
      </h2>
      <p className="mt-1 text-ink-muted">{t.dropHelp}</p>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <label className="block">
          <span className="block font-semibold">{t.eml}</span>
          <input name="eml" type="file" accept=".eml,message/rfc822,text/plain" className="mt-1 block w-full text-body file:me-3 file:rounded-sm file:border file:border-ink file:bg-white file:px-3 file:py-2 file:font-semibold" />
        </label>
        <label className="block">
          <span className="block font-semibold">{t.pasted}</span>
          <textarea name="raw" rows={4} maxLength={5_000_000} className="mt-1 w-full rounded-sm border border-ink-faint bg-white p-3 font-mono text-caption outline-none focus:border-ink focus:ring-1 focus:ring-ink" placeholder="From: …&#10;Subject: …&#10;&#10;…" />
        </label>
      </div>
      <div className="mt-4">
        <Button type="submit" size="sm" disabled={pending}>
          <Mail className="size-4" aria-hidden="true" />
          {t.process}
        </Button>
      </div>
      <div className="mt-3 space-y-2" aria-live="polite">
        <Feedback state={state} t={t} />
      </div>
    </form>
  );
}

export function InboundAddressActions({ url, t }: { url: string | null; t: T }) {
  const { state, pending, run } = useAction();
  return (
    <div className="space-y-2">
      {url ? (
        <>
          <input className={input} readOnly value={url} aria-label={t.addressLabel} data-testid="inbound-url" onFocus={(e) => e.currentTarget.select()} />
          <div className="flex flex-wrap gap-2">
            <CopyButton value={url} label={t.copyAddress} copiedLabel={t.addressCopied} />
            <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => confirm(t.confirmRegenerate) && run(issueInboundAddressAction)}>
              <RefreshCw className="size-4" aria-hidden="true" />
              {t.regenerate}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => confirm(t.confirmRevoke) && run(revokeInboundAddressAction)}>
              <Trash2 className="size-4" aria-hidden="true" />
              {t.revoke}
            </Button>
          </div>
        </>
      ) : (
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => run(issueInboundAddressAction)}>
          {t.createAddress}
        </Button>
      )}
      <div aria-live="polite">
        <Feedback state={state} t={t} />
      </div>
    </div>
  );
}

export interface QueueDefaults {
  listingId: string;
  source: string;
  externalRef: string;
  checkIn: string;
  checkOut: string;
  guestName: string;
  adults: string;
  children: string;
  total: string;
}

export function EmailQueueActions({
  emailId,
  listings,
  candidates,
  defaults,
  canRemember,
  sources,
  t,
}: {
  emailId: string;
  listings: { id: string; title: string }[];
  candidates: string[];
  defaults: QueueDefaults;
  canRemember: boolean;
  sources: { value: string; label: string }[];
  t: T;
}) {
  const id = useId();
  const [applyState, apply, applying] = useActionState(applyEmailAction.bind(null, emailId), {});
  const [createState, create, creating] = useActionState(createBookingFromEmailAction.bind(null, emailId), {});
  const { state, pending, run } = useAction();
  const v = createState.values ?? {};
  const val = (k: keyof QueueDefaults) => (v as Record<string, string | undefined>)[k] ?? defaults[k];
  const err = (k: string) => (createState.fieldErrors as Record<string, string | undefined> | undefined)?.[k];
  const ordered = [...listings].sort((a, b) => Number(candidates.includes(b.id)) - Number(candidates.includes(a.id)));
  return (
    <div className="mt-3 space-y-3">
      <form action={apply} className="flex flex-col gap-2 rounded-sm border border-line p-3 md:flex-row md:items-end" aria-label={t.applyLabel}>
        <label className="block grow">
          <span className="block text-caption font-semibold">{t.listing}</span>
          <select name="listingId" defaultValue={defaults.listingId} className={`${input} mt-1`} aria-label={t.listing}>
            <option value="">{t.asEmail}</option>
            {ordered.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title}
                {candidates.includes(l.id) ? t.suggested : ""}
              </option>
            ))}
          </select>
        </label>
        {canRemember && (
          <label className="flex items-center gap-2 text-caption md:pb-3">
            <input type="checkbox" name="remember" defaultChecked className="size-4" />
            {t.remember}
          </label>
        )}
        <Button type="submit" size="sm" disabled={applying}>
          <Check className="size-4" aria-hidden="true" />
          {t.apply}
        </Button>
      </form>
      <div aria-live="polite">
        <Feedback state={applyState} t={t} />
      </div>

      <details className="rounded-sm border border-line p-3">
        <summary className="cursor-pointer font-semibold">{t.createByHand}</summary>
        <form action={create} className="mt-3 grid gap-3 sm:grid-cols-2" aria-label={t.createByHand}>
          <label className="block">
            <span className="block text-caption font-semibold">{t.property}</span>
            <select name="listingId" required defaultValue={val("listingId")} className={`${input} mt-1`} aria-invalid={!!err("listingId")}>
              <option value="">{t.choose}</option>
              {ordered.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="block text-caption font-semibold">{t.platform}</span>
            <select name="source" required defaultValue={val("source")} className={`${input} mt-1`} aria-invalid={!!err("source")}>
              <option value="">{t.choose}</option>
              {sources.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          {(
            [
              ["externalRef", t.externalRef, "text"],
              ["guestName", t.guestName, "text"],
              ["checkIn", t.checkIn, "date"],
              ["checkOut", t.checkOut, "date"],
              ["adults", t.adults, "number"],
              ["children", t.children, "number"],
              ["total", t.total, "text"],
            ] as const
          ).map(([name, label, type]) => (
            <label key={name} className="block">
              <span className="block text-caption font-semibold">{label}</span>
              <input name={name} type={type} defaultValue={val(name)} className={`${input} mt-1`} aria-invalid={!!err(name)} {...(type === "number" && { min: 0, max: 50 })} />
              {err(name) && <span className="mt-1 block text-caption text-error">{err(name)}</span>}
            </label>
          ))}
          <input type="hidden" name="infants" value="0" />
          <input type="hidden" name="pets" value="0" />
          <div className="sm:col-span-2">
            <Button type="submit" size="sm" variant="outline" disabled={creating}>
              {t.create}
            </Button>
          </div>
        </form>
        <div className="mt-2" aria-live="polite">
          <Feedback state={createState} t={t} />
        </div>
      </details>

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => run(() => ignoreEmailAction(emailId))} aria-describedby={`${id}-ign`}>
          {t.ignore}
        </Button>
        <span id={`${id}-ign`} className="self-center text-caption text-ink-muted">
          {t.ignoreHelp}
        </span>
      </div>
      <div aria-live="polite">
        <Feedback state={state} t={t} />
      </div>
    </div>
  );
}

export function PriceReminderDone({ reminderId, label, t }: { reminderId: string; label: string; t: T }) {
  const { state, pending, run } = useAction();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="primary" disabled={pending} onClick={() => run(() => markPriceReminderDoneAction(reminderId))} aria-label={fill(t.doneOn, { label })}>
        <Check className="size-4" aria-hidden="true" />
        {t.done}
      </Button>
      <span aria-live="polite">{state.error && <span className="text-error">{state.error}</span>}</span>
    </div>
  );
}
