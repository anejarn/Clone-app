"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

interface BookingRequest {
  listingId: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  infants: number;
  pets: number;
}

/** Sends the request to the site's direct booking (POST /api/bookings), then opens « Mes séjours ». */
export function ConfirmRequest({ input, changeHref }: { input: BookingRequest; changeHref: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/bookings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
      if (res.ok) {
        router.push("/trips");
        return;
      }
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(body?.error?.message ?? "La demande n'a pas pu être envoyée. Réessayez.");
    } catch {
      setError("Pas de connexion. Réessayez dans un instant.");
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
        {pending ? "Envoi…" : "Envoyer la demande"}
      </button>
      <Link href={changeHref} className="font-semibold underline underline-offset-2">
        Modifier les dates
      </Link>
      {error && (
        <p role="alert" className="text-error sm:basis-full">
          {error}
        </p>
      )}
    </div>
  );
}
