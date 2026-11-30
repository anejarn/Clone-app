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
import { fill, guestDate, guestPrice } from "@/lib/i18n/format";
import type { GuestLocale } from "@/lib/i18n/locales";
import { siteMessages, type SiteMessages } from "@/lib/i18n/site";
import { placeName } from "@/lib/i18n/site/places";
import { getCurrentUser } from "@/lib/server/auth";
import { listBookings, utcToday, type BookingView } from "@/lib/server/bookings";
import { guestHref, guestLocale } from "@/lib/server/guest-locale";
import { privateMetadata } from "@/lib/server/guest-metadata";
import { publicOrgId } from "@/lib/server/org";
import { CancelButton } from "./CancelButton";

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
      <main className="gutter mx-auto min-h-[60vh] max-w-[1120px] pb-16 pt-8">
        <h1 className="mb-8 text-display font-semibold">{m.pages.trips.title}</h1>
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
  const bookings = await listBookings(await publicOrgId(), user.id);
  const today = utcToday();
  const upcoming = bookings.filter((b) => b.status === "CONFIRMED" && b.checkOut > today).reverse();
  const past = bookings.filter((b) => !upcoming.includes(b));

  if (bookings.length === 0) {
    return (
      <div className="max-w-md border-t border-line pt-8">
        <p className="text-title-s font-semibold">{t.emptyTitle}</p>
        <p className="mt-2 text-ink-muted">{t.emptyBody}</p>
        <Link href="/homes" className="mt-6 inline-flex h-12 items-center rounded-sm border border-ink px-6 font-semibold">
          {t.seeHomes}
        </Link>
      </div>
    );
  }
  return (
    <div className="space-y-12">
      {upcoming.length > 0 && <TripList title={t.upcoming} bookings={upcoming} today={today} locale={locale} m={m} />}
      {past.length > 0 && <TripList title={t.past} bookings={past} today={today} locale={locale} m={m} />}
    </div>
  );
}

function TripList({ title, bookings, today, locale, m }: { title: string; bookings: BookingView[]; today: Date; locale: GuestLocale; m: SiteMessages }) {
  const t = m.pages.trips;
  return (
    <section>
      <h2 className="mb-4 text-title font-semibold">{title}</h2>
      <ul className="grid gap-4 md:grid-cols-2">
        {bookings.map((b) => {
          const l = b.listing;
          const type = l.propertyType ? m.pages.propertyTypes[l.propertyType] : l.title;
          return (
            <li key={b.id} data-testid="trip" className="flex gap-4 rounded-lg border border-line p-4">
              <div className="relative size-24 shrink-0 overflow-hidden rounded-md bg-line-soft">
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
                {b.status === "CONFIRMED" && b.source === "DIRECT" && b.checkIn > today && <CancelButton bookingId={b.id} />}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
