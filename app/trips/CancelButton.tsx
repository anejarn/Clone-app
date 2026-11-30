"use client";

import { useState, useTransition } from "react";
import { useSiteI18n } from "@/components/i18n/SiteI18n";
import { cancelTrip } from "./actions";

export function CancelButton({ bookingId }: { bookingId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { t } = useSiteI18n();
  return (
    <div>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!confirm(t.trips.confirmCancel)) return;
          start(async () => setError((await cancelTrip(bookingId)).error ?? null));
        }}
        className="font-semibold underline underline-offset-2 disabled:opacity-50"
      >
        {pending ? t.trips.cancelling : t.trips.cancel}
      </button>
      {error && (
        <p role="alert" className="mt-1 text-error">
          {error}
        </p>
      )}
    </div>
  );
}
