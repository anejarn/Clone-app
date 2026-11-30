import type { Metadata } from "next";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { GuestShell } from "@/components/i18n/GuestShell";
import { LocaleLink as Link } from "@/components/i18n/SiteI18n";
import { guestsText } from "@/components/search/summary";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { indicativeLine, indicativeRates } from "@/lib/i18n/currency";
import { fill, guestIsoDate, guestPrice, plural } from "@/lib/i18n/format";
import type { GuestLocale } from "@/lib/i18n/locales";
import { pickTranslated } from "@/lib/i18n/localized";
import { siteMessages, type SiteMessages } from "@/lib/i18n/site";
import { placeName } from "@/lib/i18n/site/places";
import { isWellFormedId } from "@/lib/ids";
import { staySummary } from "@/lib/listing/stay";
import { getCurrentUser } from "@/lib/server/auth";
import { quoteStay, stayInputSchema, type Quote } from "@/lib/server/bookings";
import { listingHref } from "@/lib/server/cards";
import { AppError } from "@/lib/server/errors";
import { guestHref, guestLocale } from "@/lib/server/guest-locale";
import { privateMetadata } from "@/lib/server/guest-metadata";
import { listingPage } from "@/lib/server/listing-page";
import { publicOrgId } from "@/lib/server/org";
import { toSearchParams } from "@/lib/search/params";
import { ConfirmRequest } from "./ConfirmRequest";

export function generateMetadata(): Promise<Metadata> {
  return privateMetadata((m) => ({ title: m.pages.booking.title }));
}

/**
 * The direct booking request (V2-3, brought forward; no payment until V2-1): the stay chosen on /logements/[id],
 * checked and priced again by the server (quoteStay), then sent by the guest to POST /api/bookings, the site's
 * existing direct booking. A visitor without an account signs in first and comes back here.
 */
export const instant = false;

export default async function Page({ params, searchParams }: PageProps<"/logements/[id]/reserver">) {
  await connection();
  const [{ id }, raw] = await Promise.all([params, searchParams]);
  if (!isWellFormedId(id)) notFound();
  const sp = new URLSearchParams(Object.entries(raw).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  const user = await getCurrentUser();
  const locale = await guestLocale();
  const m = siteMessages(locale);
  const t = m.pages.booking;
  const errors = m.ui.errors as Record<string, string>;
  // `next` stays unprefixed: the sign-in page sends the guest on in its own language.
  if (!user) redirect(await guestHref(`/login?next=${encodeURIComponent(`/logements/${id}/reserver?${sp.toString()}`)}`));

  const orgId = await publicOrgId();
  const l = await listingPage(orgId, id);
  if (!l) notFound();
  const num = (k: string) => (sp.get(k) && /^\d{1,2}$/.test(sp.get(k)!) ? Number(sp.get(k)) : undefined);
  const back = listingHref(id, {
    checkin: sp.get("checkin") ?? undefined,
    checkout: sp.get("checkout") ?? undefined,
    adults: num("adults"),
    children: num("children"),
    infants: num("infants"),
    pets: num("pets"),
  });
  const parsed = stayInputSchema.safeParse({
    checkIn: sp.get("checkin"),
    checkOut: sp.get("checkout"),
    adults: sp.get("adults") ?? 1,
    children: sp.get("children") ?? 0,
    infants: sp.get("infants") ?? 0,
    pets: sp.get("pets") ?? 0,
  });

  let quote: Quote | null = null;
  let problem: string | null = parsed.success ? null : t.chooseOnListing;
  if (parsed.success) {
    try {
      quote = await quoteStay(orgId, id, parsed.data);
      if (!quote.available) problem = t.unavailable;
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      // The server's refusals are written in French; the other languages have one text per error code.
      problem = locale === "fr" ? e.message : (errors[e.code] ?? errors.fallback);
    }
  }

  const title = pickTranslated(l.title, l.titleTranslations, locale).text;
  return (
    <GuestShell locale={locale}>
      <Header variant="compact" />
      <main className="gutter mx-auto min-h-[60vh] max-w-[960px] pb-16 pt-8" data-testid="booking-request">
        <Link href={back} className="text-caption font-semibold underline underline-offset-2">
          {t.back}
        </Link>
        <h1 className="mb-8 mt-3 text-display font-semibold">{t.title}</h1>
        <div className="grid gap-10 md:grid-cols-[minmax(0,1fr)_340px]">
          <div>
            {problem || !quote || !parsed.success ? (
              <div role="alert" className="rounded-lg border border-error/40 bg-surface-2 p-5">
                <p className="font-semibold">{t.cannotSend}</p>
                <p className="mt-1 text-ink-muted">{problem}</p>
                <Link href={back} className="mt-4 inline-flex h-11 items-center rounded-sm border border-ink px-5 font-semibold">
                  {t.otherDates}
                </Link>
              </div>
            ) : (
              <Request l={l} quote={quote} input={parsed.data} locale={locale} m={m} />
            )}
          </div>
          <aside className="h-fit overflow-hidden rounded-lg border border-line">
            {l.photos[0] && (
              <div className="relative aspect-[4/3] bg-line-soft">
                <Image src={l.photos[0].url} alt="" fill sizes="340px" className="object-cover" />
              </div>
            )}
            <div className="p-4">
              <p className="font-semibold">{title}</p>
              <p className="text-caption text-ink-muted">{fill(t.place, { place: placeName(l.place, locale) })}</p>
            </div>
          </aside>
        </div>
      </main>
      <Footer />
    </GuestShell>
  );
}

function Request({
  l,
  quote,
  input,
  locale,
  m,
}: {
  l: NonNullable<Awaited<ReturnType<typeof listingPage>>>;
  quote: Quote;
  input: ReturnType<typeof stayInputSchema.parse>;
  locale: GuestLocale;
  m: SiteMessages;
}) {
  const t = m.pages.booking;
  const x = m.ui.planner;
  const s = staySummary({
    listingId: l.id,
    checkIn: quote.checkIn,
    checkOut: quote.checkOut,
    nightPrices: quote.nightPrices,
    cleaningFeeCents: quote.cleaningFeeCents,
    guests: input,
    tax: l.tax,
    eurRateMicros: l.eurRateMicros,
  });
  const n = plural(m.ui.counts.nights, s.nights, locale);
  const price = (cents: number) => guestPrice(cents, locale);
  return (
    <div className="space-y-8">
      <section aria-labelledby="trip">
        <h2 id="trip" className="mb-3 text-title-s font-semibold">
          {t.yourStay}
        </h2>
        <dl className="grid grid-cols-2 gap-4">
          <div>
            <dt className="font-semibold">{t.dates}</dt>
            <dd className="text-ink-muted">{fill(t.datesValue, { from: guestIsoDate(quote.checkIn, locale), to: guestIsoDate(quote.checkOut, locale), nights: n })}</dd>
          </div>
          <div>
            <dt className="font-semibold">{t.guests}</dt>
            <dd className="text-ink-muted">{guestsText(input, m.ui.counts, locale)}</dd>
          </div>
        </dl>
      </section>
      <section aria-labelledby="price">
        <h2 id="price" className="mb-3 text-title-s font-semibold">
          {t.priceDetail}
        </h2>
        <dl className="space-y-2" data-testid="request-breakdown">
          <Line
            label={s.uniformNightlyCents !== null ? fill(x.nightsAt, { price: price(s.uniformNightlyCents), nights: n }) : fill(x.nightsAverage, { nights: n, price: price(s.averageNightlyCents) })}
            amount={price(s.stayCents)}
          />
          {s.cleaningFeeCents > 0 && <Line label={x.cleaning} amount={price(s.cleaningFeeCents)} />}
          <Line label={x.total} amount={price(s.totalCents)} strong testId="request-total" />
          {s.touristTaxCents !== null && <Line label={t.taxLine} amount={price(s.touristTaxCents)} />}
        </dl>
        {/* The price is in dirhams; euros, pounds and dollars are an indicative equivalent (lib/i18n/currency.ts). */}
        <p className="mt-2 text-caption text-ink-muted" data-testid="indicative-total">
          {fill(t.indicative, { amounts: indicativeLine(s.grandTotalCents, indicativeRates({ eurRateMicros: l.eurRateMicros }), locale) })}
        </p>
      </section>
      <section aria-labelledby="terms" className="space-y-2 text-ink-muted">
        <h2 id="terms" className="text-title-s font-semibold text-ink">
          {t.before}
        </h2>
        <p>{t.noPayment}</p>
        <p>{t.cancellation}</p>
      </section>
      <ConfirmRequest
        input={{ listingId: l.id, checkIn: quote.checkIn, checkOut: quote.checkOut, adults: input.adults, children: input.children, infants: input.infants, pets: input.pets }}
        changeHref={`/logements/${encodeURIComponent(l.id)}?${toSearchParams({ checkin: quote.checkIn, checkout: quote.checkOut }).toString()}#disponibilites`}
      />
    </div>
  );
}

function Line({ label, amount, strong, testId }: { label: string; amount: string; strong?: boolean; testId?: string }) {
  return (
    <div className={strong ? "flex justify-between gap-4 border-t border-line pt-2 font-semibold" : "flex justify-between gap-4"}>
      <dt>{label}</dt>
      <dd className="tabular-nums" data-testid={testId}>
        {amount}
      </dd>
    </div>
  );
}
