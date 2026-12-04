import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { GuestShell } from "@/components/i18n/GuestShell";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { fill, guestMad } from "@/lib/i18n/format";
import { DEFAULT_GUEST_LOCALE, matchLocale } from "@/lib/i18n/locales";
import { siteMessages } from "@/lib/i18n/site";
import { getCurrentUser } from "@/lib/server/auth";
import { finalizeBookingPayment } from "@/lib/server/payments/callback";
import { runInOrganization } from "@/lib/server/db-scope";
import { payerPayment } from "@/lib/server/payments/views";
import { guestLocale } from "@/lib/server/guest-locale";

/** Rendered at request time (cookies, the payment's state). */
export const instant = false;

export const metadata: Metadata = { title: "Paiement", robots: { index: false, follow: false } };

/**
 * V2-1: where the provider sends the payer back (/paiement/retour/<id>?k=<key>). Never trusts the address: the status
 * is the one the provider's signed callback set (lib/server/payments/callback.ts); the key (or the signed-in payer)
 * opens it. In the payer's language. A succeeded booking payment whose booking isn't created yet is finalized here too
 * (idempotent). While PENDING, the page reloads itself.
 */
export default async function Page({ params, searchParams }: PageProps<"/paiement/retour/[id]">) {
  await connection();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const key = typeof sp.k === "string" ? sp.k : undefined;
  const user = await getCurrentUser();
  let p = await payerPayment(id, { key, userId: user?.id ?? null });
  if (p && p.purpose === "BOOKING" && p.status === "SUCCEEDED" && !p.bookingId && !p.anomaly) {
    const org = p.organizationId;
    await runInOrganization(org, () => finalizeBookingPayment(org, id));
    p = await payerPayment(id, { key, userId: user?.id ?? null });
  }
  const locale = matchLocale(p?.locale) ?? (await guestLocale()) ?? DEFAULT_GUEST_LOCALE;
  const t = siteMessages(locale).pages.payment;
  const receiptHref = p ? `/paiement/recu/${p.id}${key ? `?k=${encodeURIComponent(key)}` : ""}` : "";
  return (
    <GuestShell locale={locale}>
      <Header variant="compact" />
      <main className="gutter mx-auto min-h-[60vh] max-w-[720px] pb-16 pt-8" data-testid="payment-return" data-status={p?.status ?? "NOT_FOUND"}>
        {p?.status === "PENDING" && <meta httpEquiv="refresh" content="3" />}
        {!p ? (
          <h1 className="title-rule font-display text-display font-semibold">{t.notFound}</h1>
        ) : (
          <>
            <h1 className="title-rule font-display text-display font-semibold" data-testid="payment-return-title">
              {p.status === "SUCCEEDED" ? t.succeeded : p.status === "FAILED" ? t.failed : p.status === "PENDING" ? t.pending : t.cancelled}
            </h1>
            <p className="mt-2 text-ink-muted">{fill(t.amount, { amount: guestMad(p.amountCents, locale) })}</p>
            <p className="mt-4" data-testid="payment-return-body">
              {p.status === "SUCCEEDED"
                ? p.anomaly === "DATES_TAKEN"
                  ? t.datesTaken
                  : p.purpose === "BOOKING"
                    ? t.succeededBooking
                    : t.succeededOther
                : p.status === "FAILED"
                  ? t.failedBody
                  : p.status === "PENDING"
                    ? t.pendingBody
                    : t.cancelledBody}
            </p>
            <div className="mt-6 flex flex-wrap gap-4">
              {p.status === "SUCCEEDED" && p.receiptNumber && (
                <a href={receiptHref} className="inline-flex h-11 items-center rounded-sm border border-ink px-5 font-semibold" data-testid="payment-receipt-link">
                  {t.downloadReceipt}
                </a>
              )}
              {p.purpose === "BOOKING" && (
                <Link href="/trips" className="inline-flex h-11 items-center rounded-sm bg-brand px-5 font-semibold text-white">
                  {p.status === "SUCCEEDED" || p.bookingId ? t.toTrips : t.retry}
                </Link>
              )}
              {p.purpose === "RESIDENT" && p.residentRequest && (
                <Link href={p.residentRequest.coproprieteId ? `/copropriete/${p.residentRequest.coproprieteId}/services/${p.residentRequestId}` : `/proprietaire/services/${p.residentRequestId}`} className="inline-flex h-11 items-center rounded-sm bg-brand px-5 font-semibold text-white">
                  {t.toServices}
                </Link>
              )}
              {p.purpose === "SERVICE" && <p className="text-ink-muted">{t.closeHint}</p>}
            </div>
          </>
        )}
      </main>
      <Footer />
    </GuestShell>
  );
}
