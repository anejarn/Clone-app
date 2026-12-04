import { Luggage } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { GuestShell } from "@/components/i18n/GuestShell";
import { LocaleLink as Link } from "@/components/i18n/SiteI18n";
import { guestsText } from "@/components/search/summary";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { BAND_TITLE, PageBand } from "@/components/layout/PageBand";
import { fill, guestDate, guestPrice } from "@/lib/i18n/format";
import type { GuestLocale } from "@/lib/i18n/locales";
import { siteMessages, type SiteMessages } from "@/lib/i18n/site";
import { placeName } from "@/lib/i18n/site/places";
import { getCurrentUser } from "@/lib/server/auth";
import { listBookings, utcToday, type BookingView } from "@/lib/server/bookings";
import { guestHref, guestLocale } from "@/lib/server/guest-locale";
import { privateMetadata } from "@/lib/server/guest-metadata";
import { publicOrgId } from "@/lib/server/org";
import { guestBookingPayments, type GuestBookingPayment } from "@/lib/server/payments/views";
import { paymentsAvailability } from "@/lib/server/payments/settings";
import { guestIsoDate, guestMad } from "@/lib/i18n/format";
import { CancelButton } from "./CancelButton";
import { PayDueButton } from "./PayDueButton";

/** In the visitor's language (their cookie, else their browser's): rendered at request time. */
export const instant = false;

export function generateMetadata(): Promise<Metadata> {
  return privateMetadata((m) => ({ title: m.pages.trips.title }));
}

export default async function Page() {
  const locale = await guestLocale();
  const m = siteMessages(locale);
  return (
    <GuestShell locale={locale}>
      <Header variant="compact" />
      <PageBand title={<h1 className={BAND_TITLE}>{m.pages.trips.title}</h1>} />
      <main className="gutter mx-auto min-h-[60vh] max-w-[1120px] pb-16 pt-10">
        <Suspense fallback={<p className="text-ink-muted">{m.pages.trips.loading}</p>}>
          <Trips locale={locale} m={m} />
        </Suspense>
      </main>
      <Footer />
      <MobileBottomNav active="trips" />
    </GuestShell>
  );
}

async function Trips({ locale, m }: { locale: GuestLocale; m: SiteMessages }) {
  const t = m.pages.trips;
  const user = await getCurrentUser();
  if (!user) redirect(await guestHref("/login?next=/trips"));
  const orgId = await publicOrgId();
  const bookings = await listBookings(orgId, user.id);
  // V2-1: what each stay paid online and what is still due.
  const [pay, av] = await Promise.all([guestBookingPayments(orgId, user.id, bookings.map((b) => b.id)), paymentsAvailability(orgId)]);
  const today = utcToday();
  const upcoming = bookings.filter((b) => b.status === "CONFIRMED" && b.checkOut > today).reverse();
  const past = bookings.filter((b) => !upcoming.includes(b));

  if (bookings.length === 0) {
    return (
      <div className="max-w-md rounded-xl bg-sand p-8">
        <span aria-hidden className="mb-5 grid size-14 place-items-center rounded-full bg-white text-brand shadow-e1">
          <Luggage className="size-6" />
        </span>
        <p className="font-display text-title font-semibold">{t.emptyTitle}</p>
        <p className="mt-2 text-ink-muted">{t.emptyBody}</p>
        <Link href="/homes" className="mt-6 inline-flex h-12 items-center rounded-pill bg-brand px-7 font-semibold text-white shadow-e3 transition hover:bg-brand-strong">
          {t.seeHomes}
        </Link>
      </div>
    );
  }
  return (
    <div className="space-y-12">
      {upcoming.length > 0 && <TripList title={t.upcoming} bookings={upcoming} today={today} locale={locale} m={m} pay={pay} online={av.online} />}
      {past.length > 0 && <TripList title={t.past} bookings={past} today={today} locale={locale} m={m} pay={pay} online={false} />}
    </div>
  );
}

function TripList({ title, bookings, today, locale, m, pay, online }: { title: string; bookings: BookingView[]; today: Date; locale: GuestLocale; m: SiteMessages; pay: Map<string, GuestBookingPayment>; online: boolean }) {
  const t = m.pages.trips;
  return (
    <section>
      <h2 className="title-rule mb-5 font-display text-title font-semibold">{title}</h2>
      <ul className="grid gap-4 md:grid-cols-2">
        {bookings.map((b) => {
          const l = b.listing;
          const type = l.propertyType ? m.pages.propertyTypes[l.propertyType] : l.title;
          return (
            <li key={b.id} data-testid="trip" className="flex gap-4 rounded-xl border border-line-soft bg-white p-4 shadow-e1 transition hover:shadow-card">
              <div className="relative size-28 shrink-0 overflow-hidden rounded-lg bg-line-soft">
                {l.photos[0] && <Image src={l.photos[0].url} alt="" fill sizes="96px" className="object-cover" />}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="truncate font-semibold">
                  {fill(m.pages.card.typeIn, { type, place: placeName(l.place, locale) })}
                </p>
                <p className="text-ink-muted">
                  {fill(t.dates, { from: guestDate(b.checkIn, locale), to: guestDate(b.checkOut, locale) })} · {guestsText(b, m.ui.counts, locale)}
                </p>
                <p>
                  {/* Only platform bookings can lack an amount (not known yet). */}
                  {b.totalCents !== null && (
                    <>
                      {t.total} <span className="font-semibold">{guestPrice(b.totalCents, locale)}</span>
                    </>
                  )}
                  {b.status === "CANCELLED" && <span className="ms-2 rounded-pill bg-surface-3 px-2 py-0.5 text-micro font-semibold">{t.cancelled}</span>}
                </p>
                {pay.has(b.id) && <TripPayment p={pay.get(b.id)!} bookingId={b.id} payable={online && b.status === "CONFIRMED"} locale={locale} m={m} />}
                {b.status === "CONFIRMED" && b.source === "DIRECT" && b.checkIn > today && <CancelButton bookingId={b.id} />}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** V2-1: paid, due (and by when), the pay button and the receipts of one stay paid online. */
function TripPayment({ p, bookingId, payable, locale, m }: { p: GuestBookingPayment; bookingId: string; payable: boolean; locale: GuestLocale; m: SiteMessages }) {
  const t = m.pages.payment;
  const amount = (c: number) => guestMad(c, locale);
  return (
    <div className="space-y-1 text-caption" data-testid="trip-payment" data-state={p.state}>
      {p.paidCents > 0 && <p>{fill(t.paid, { amount: amount(p.paidCents) })}</p>}
      {p.state === "PAID" ? (
        <p className="font-semibold">{t.allPaid}</p>
      ) : p.dueCents > 0 ? (
        <p className={p.state === "OVERDUE" ? "font-semibold text-error" : "font-semibold"} data-testid="trip-due">
          {p.state === "OVERDUE" ? fill(t.overdue, { amount: amount(p.dueCents) }) : p.dueOn && p.state === "BALANCE_DUE" ? fill(t.dueBy, { amount: amount(p.dueCents), date: guestIsoDate(p.dueOn, locale) }) : fill(t.due, { amount: amount(p.dueCents) })}
        </p>
      ) : null}
      {payable && p.nextCents > 0 && <PayDueButton bookingId={bookingId} label={fill(p.paidCents > 0 ? t.payBalance : t.payDepositNow, { amount: amount(p.nextCents) })} />}
      {p.receipts.length > 0 && (
        <p className="flex flex-wrap gap-3">
          {p.receipts.map((r) => (
            <a key={r.id} href={`/paiement/recu/${r.id}`} className="underline" data-testid="trip-receipt">
              {fill(t.receipt, { number: r.number })}
            </a>
          ))}
        </p>
      )}
    </div>
  );
}
