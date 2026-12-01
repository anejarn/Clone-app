"use client";

import { useState } from "react";
import { useSiteI18n } from "@/components/i18n/SiteI18n";

/** « Payer le solde » (V2-1): POST /api/payments/checkout { bookingId }, then the provider's page. */
export function PayDueButton({ bookingId, label }: { bookingId: string; label: string }) {
  const { t, locale } = useSiteI18n();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pay = async () => {
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/payments/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookingId }) });
      if (res.ok) {
        window.location.assign(((await res.json()) as { redirectUrl: string }).redirectUrl);
        return;
      }
      const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
      const byCode = (t.errors as Record<string, string>)[body?.error?.code ?? ""];
      setError((locale === "fr" ? body?.error?.message : byCode) ?? t.errors.fallback);
    } catch {
      setError(t.confirm.offline);
    }
    setPending(false);
  };
  return (
    <div className="space-y-1">
      <button type="button" onClick={pay} disabled={pending} data-testid="trip-pay" className="h-10 rounded-sm bg-brand px-4 font-semibold text-white hover:bg-brand-strong disabled:opacity-60">
        {label}
      </button>
      {error && (
        <p role="alert" className="text-error">
          {error}
        </p>
      )}
    </div>
  );
}
