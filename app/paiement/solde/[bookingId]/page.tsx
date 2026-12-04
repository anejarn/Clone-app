import type { Metadata } from "next";
import { connection } from "next/server";
import { GuestShell } from "@/components/i18n/GuestShell";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { todayInTimeZone } from "@/lib/dates";
import { fill, guestDate, guestMad } from "@/lib/i18n/format";
import { matchLocale } from "@/lib/i18n/locales";
import { siteMessages } from "@/lib/i18n/site";
import { amountDueNow, paidNet } from "@/lib/payments/amounts";
import { toISODate } from "@/lib/search/params";
import { db } from "@/lib/server/db";
import { guestLocale } from "@/lib/server/guest-locale";
import { publicOrgId } from "@/lib/server/org";
import { balanceLinkValid } from "@/lib/server/payments/keys";
import { ID_RE } from "@/lib/server/schemas";
import { payBalanceByLinkAction } from "./actions";
import { PayButton } from "@/components/payments/PayButton";

/** Rendered at request time (cookies, the payment's state). */
export const instant = false;

export const metadata: Metadata = { title: "Paiement", robots: { index: false, follow: false } };

/** V2-1: the balance link e-mailed to a guest (/paiement/solde/<booking>?s=<signature>): what is due, and « Payer ». */
export default async function Page({ params, searchParams }: PageProps<"/paiement/solde/[bookingId]">) {
  await connection();
  const [{ bookingId }, sp] = await Promise.all([params, searchParams]);
  const sig = typeof sp.s === "string" ? sp.s : "";
  const locale = matchLocale(typeof sp.lang === "string" ? sp.lang : null) ?? (await guestLocale());
  const t = siteMessages(locale).pages.payment;
  const ok = ID_RE.test(bookingId) && balanceLinkValid(bookingId, sig);
  const orgId = await publicOrgId();
  const b = ok
    ? await db.booking.findFirst({
        where: { id: bookingId, organizationId: orgId, status: "CONFIRMED", source: "DIRECT" },
        select: { checkIn: true, checkOut: true, paymentPlan: true, payments: { select: { status: true, amountCents: true, refundedCents: true } }, listing: { select: { place: { select: { timezone: true } } } } },
      })
    : null;
  const due =
    b?.paymentPlan &&
    amountDueNow(
      { mode: b.paymentPlan.mode, totalCents: b.paymentPlan.totalCents, depositCents: b.paymentPlan.depositCents, balanceDueOn: b.paymentPlan.balanceDueOn ? toISODate(b.paymentPlan.balanceDueOn) : null },
      paidNet(b.payments),
      toISODate(todayInTimeZone(b.listing.place.timezone)),
    );
  return (
    <GuestShell locale={locale}>
      <Header variant="compact" />
      <main className="gutter mx-auto min-h-[60vh] max-w-[720px] pb-16 pt-8" data-testid="balance-page">
        {!b ? (
          <h1 className="title-rule font-display text-display font-semibold">{t.notFound}</h1>
        ) : (
          <>
            <h1 className="title-rule font-display text-display font-semibold">{t.balanceTitle}</h1>
            <p className="mt-2 text-ink-muted">{fill(t.balanceIntro, { from: guestDate(b.checkIn, locale), to: guestDate(b.checkOut, locale) })}</p>
            {due ? (
              <div className="mt-6">
                <PayButton action={payBalanceByLinkAction.bind(null, bookingId, sig)} label={fill(t.payBalance, { amount: guestMad(due.amountCents, locale) })} pendingLabel={t.paying} failed={t.startFailed} testId="balance-pay" />
              </div>
            ) : (
              <p className="mt-6">{t.balanceNothing}</p>
            )}
          </>
        )}
      </main>
      <Footer />
    </GuestShell>
  );
}
