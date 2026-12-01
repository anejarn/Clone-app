"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { LocaleLink as Link, useSiteI18n } from "@/components/i18n/SiteI18n";

interface BookingRequest {
  listingId: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  infants: number;
  pets: number;
  /** V2-3: the promo code shown in the breakdown (checked again by the server). */
  promoCode?: string | null;
}

/** Sends the request to the site's direct booking (POST /api/bookings), then opens « Mes séjours ». */
export function ConfirmRequest({ input, changeHref }: { input: BookingRequest; changeHref: string }) {
  const router = useRouter();
  const { t, locale, href } = useSiteI18n();
  const c = t.confirm;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setPending(true);
    setError(null);
    try {
      // The page's language goes with the request: the stay's guide and messages will be in it.
      const res = await fetch("/api/bookings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...input, locale }) });
      if (res.ok) {
        router.push(href("/trips"));
        return;
      }
      const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
      // The server's refusals are written in French; the other languages have one text per error code.
      const byCode = (t.errors as Record<string, string>)[body?.error?.code ?? ""];
      setError((locale === "fr" ? body?.error?.message : byCode) ?? c.failed);
    } catch {
      setError(c.offline);
    }
    setPending(false);
  };
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <button
        type="button"
        onClick={send}
        disabled={pending}
        className="h-12 rounded-sm bg-brand px-8 font-semibold text-white hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-deep disabled:opacity-60"
      >
        {pending ? c.sending : c.send}
      </button>
      <Link href={changeHref} className="font-semibold underline underline-offset-2">
        {c.changeDates}
      </Link>
      {error && (
        <p role="alert" className="text-error sm:basis-full">
          {error}
        </p>
      )}
    </div>
  );
}
