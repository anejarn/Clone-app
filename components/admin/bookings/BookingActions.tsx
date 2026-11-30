"use client";

import { useActionState } from "react";
import { cancelBookingAction, rescheduleBookingAction, type BookingActionState } from "@/app/admin/reservations/actions";
import { Button } from "@/components/ui/Button";
import type { BookingSource } from "@/lib/generated/prisma/enums";
import type { StaffMessages } from "@/lib/i18n/staff";

/** The forms' texts in the member's language (lib/i18n/staff `bookings.forms`), passed by the page. */
type Texts = StaffMessages["bookings"]["forms"];

const input =
  "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink aria-[invalid=true]:border-error";
const card = "rounded-lg border border-line bg-white p-4 md:p-6";

function Feedback({ state }: { state: BookingActionState }) {
  if (state.error) {
    return (
      <div role="alert" className="rounded-sm border border-error bg-[#fdecea] p-3 text-error">
        <p>{state.error}</p>
        {state.fieldErrors && (
          <ul className="mt-1 list-disc ps-5">
            {Object.entries(state.fieldErrors).map(([k, m]) => (
              <li key={k}>{m}</li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  if (state.message) {
    return (
      <p role="status" className="rounded-sm bg-brand-tint p-3 font-medium text-brand-deep">
        {state.message}
      </p>
    );
  }
  return null;
}

/** New dates for the same listing (ADMIN). A direct booking is re-priced at its own nightly price. */
export function RescheduleForm({ bookingId, source, checkIn, checkOut, t }: { bookingId: string; source: BookingSource; checkIn: string; checkOut: string; t: Texts }) {
  const [state, action, pending] = useActionState(rescheduleBookingAction.bind(null, bookingId), {});
  return (
    <form action={action} noValidate className={`${card} space-y-3`}>
      <h2 className="text-title-s font-semibold">{t.rescheduleTitle}</h2>
      <p className="text-ink-muted">
        {source === "DIRECT" ? t.rescheduleDirect : source === "OWNER" ? t.rescheduleOwner : t.reschedulePlatform}
      </p>
      <Feedback state={state} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{t.newCheckIn}</span>
          <input type="date" name="checkIn" required defaultValue={checkIn} className={input} />
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{t.newCheckOut}</span>
          <input type="date" name="checkOut" required defaultValue={checkOut} className={input} />
        </label>
      </div>
      {source === "DIRECT" && (
        <label className="flex items-start gap-3">
          <input type="checkbox" name="allowShortStay" className="mt-1 size-4 accent-brand" />
          <span>{t.shortStay}</span>
        </label>
      )}
      <Button type="submit" variant="dark" disabled={pending}>
        {pending ? t.wait : t.saveDates}
      </Button>
    </form>
  );
}

/** Cancels the booking or lifts the owner block (ADMIN); the row is kept. */
export function CancelForm({ bookingId, source, t }: { bookingId: string; source: BookingSource; t: Texts }) {
  const [state, action, pending] = useActionState(cancelBookingAction.bind(null, bookingId), {});
  const owner = source === "OWNER";
  return (
    <form action={action} className={`${card} space-y-3`}>
      <h2 className="text-title-s font-semibold">{owner ? t.lift : t.cancel}</h2>
      <p className="text-ink-muted">
        {owner ? t.liftText : source === "DIRECT" ? t.cancelDirect : t.cancelPlatform}
      </p>
      <Feedback state={state} />
      <label className="flex items-start gap-3">
        <input type="checkbox" name="confirm" required className="mt-1 size-4 accent-brand" />
        <span>{owner ? t.confirmLift : t.confirmCancel}</span>
      </label>
      <Button type="submit" variant="outline" disabled={pending} className="border-error text-error hover:bg-[#fdecea]">
        {pending ? t.wait : owner ? t.lift : t.cancel}
      </Button>
    </form>
  );
}
