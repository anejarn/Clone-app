"use client";

import { Trash2 } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { createGuestFlagAction, deleteGuestFlagAction, eraseGuestFlagsAction, setGuestFlagRetentionAction, type GuestFlagFormState } from "@/app/admin/voyageurs-signales/actions";
import { Feedback } from "@/components/admin/guide/GuideForms";
import { GUEST_FLAG_CATEGORIES, GUEST_FLAG_LIMITS } from "@/lib/guest-flags/form";
import type { StaffMessages } from "@/lib/i18n/staff";
import { fill } from "@/lib/i18n/staff/text";

/**
 * Voyageurs signalés (Lot 9c): the forms; the server actions check the role and everything else again. Texts in the
 * member's language, from the page (lib/i18n/staff `guestFlags.forms`).
 */
type T = StaffMessages["guestFlags"]["forms"];

const input = "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink aria-[invalid=true]:border-error";

export function GuestFlagForm({ bookingId, today, earliest, t, categories }: { bookingId: string; today: string; earliest: string; t: T; categories: StaffMessages["bookings"]["flagCategory"] }) {
  const [state, action, pending] = useActionState<GuestFlagFormState, FormData>(createGuestFlagAction.bind(null, bookingId), {});
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form key={state.saved ?? 0} action={action} noValidate className="space-y-3" data-testid="guest-flag-form">
      <Feedback state={state} />
      <div className="grid gap-3 md:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{t.reason}</span>
          <select name="category" defaultValue={v.category ?? ""} className={input} aria-invalid={e.category ? true : undefined}>
            <option value="">{t.choose}</option>
            {GUEST_FLAG_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {categories[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{t.date}</span>
          <input type="date" name="incidentDate" min={earliest} max={today} defaultValue={v.incidentDate ?? (today < earliest ? earliest : today)} className={input} aria-invalid={e.incidentDate ? true : undefined} />
        </label>
      </div>
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{fill(t.note, { max: GUEST_FLAG_LIMITS.note })}</span>
        <textarea
          name="note"
          rows={3}
          maxLength={GUEST_FLAG_LIMITS.note}
          defaultValue={v.note ?? ""}
          placeholder={t.notePlaceholder}
          className="min-h-20 w-full rounded-sm border border-ink-faint bg-white px-3 py-2 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink"
          aria-invalid={e.note ? true : undefined}
        />
      </label>
      <label className="flex items-start gap-2 text-caption">
        <input type="checkbox" name="factual" className="mt-0.5 size-4 accent-brand" />
        {t.factual}
      </label>
      <button type="submit" disabled={pending} className="inline-flex h-11 items-center rounded-sm border border-error bg-white px-4 font-semibold text-error hover:bg-[#fdecea] disabled:opacity-60">
        {t.submit}
      </button>
    </form>
  );
}

export function DeleteGuestFlagButton({ flagId, t }: { flagId: string; t: T }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!window.confirm(t.confirmDelete)) return;
          start(async () => setMsg((await deleteGuestFlagAction(flagId)).error ?? null));
        }}
        className="inline-flex h-10 items-center gap-2 rounded-sm border border-line px-3 text-caption font-semibold text-error hover:bg-surface-2"
        data-testid="guest-flag-delete"
      >
        <Trash2 className="size-4" aria-hidden="true" />
        {t.delete}
      </button>
      {msg && (
        <span role="alert" className="ms-2 text-caption text-error">
          {msg}
        </span>
      )}
    </span>
  );
}

export function EraseForm({ t }: { t: T }) {
  const [state, action, pending] = useActionState<GuestFlagFormState, FormData>(eraseGuestFlagsAction, {});
  return (
    <form action={action} className="space-y-3" data-testid="guest-flag-erase">
      <Feedback state={state} />
      <div className="grid gap-3 md:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{t.email}</span>
          <input type="email" name="email" autoComplete="off" className={input} />
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{t.phone}</span>
          <input type="tel" name="phone" autoComplete="off" dir="ltr" className={input} />
        </label>
      </div>
      <button type="submit" disabled={pending} className="inline-flex h-11 items-center rounded-sm border border-ink bg-white px-4 font-semibold hover:bg-surface-2 disabled:opacity-60">
        {t.erase}
      </button>
    </form>
  );
}

export function RetentionDaysForm({ days, t }: { days: number; t: T }) {
  const [state, action, pending] = useActionState<GuestFlagFormState, FormData>(setGuestFlagRetentionAction, {});
  return (
    <form action={action} className="flex flex-wrap items-end gap-3" data-testid="guest-flag-retention">
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{t.days}</span>
        <input name="days" inputMode="numeric" defaultValue={String(days)} className="h-11 w-36 rounded-sm border border-ink-faint bg-white px-3 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink" />
      </label>
      <button type="submit" disabled={pending} className="inline-flex h-11 items-center rounded-sm bg-ink px-4 font-semibold text-white hover:bg-black disabled:opacity-60">
        {t.save}
      </button>
      <div className="w-full">
        <Feedback state={state} />
      </div>
    </form>
  );
}
