import type { Metadata } from "next";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { GuestShell } from "@/components/i18n/GuestShell";
import { LocaleLink as Link } from "@/components/i18n/SiteI18n";
import { guestsText } from "@/components/search/summary";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { BAND_TITLE, PageBand } from "@/components/layout/PageBand";
import { indicativeLine, indicativeRates } from "@/lib/i18n/currency";
import { fill, guestIsoDate, guestMad, guestPrice, plural } from "@/lib/i18n/format";
import type { GuestLocale } from "@/lib/i18n/locales";
import { pickTranslated } from "@/lib/i18n/localized";
import { siteMessages, type SiteMessages } from "@/lib/i18n/site";
import { placeName } from "@/lib/i18n/site/places";
import { isWellFormedId } from "@/lib/ids";
import { staySummary } from "@/lib/listing/stay";
import { getCurrentUser } from "@/lib/server/auth";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { todayInTimeZone } from "@/lib/dates";
import { quoteStay, stayInputSchema, type Quote } from "@/lib/server/bookings";
import { db } from "@/lib/server/db";
import { evaluatePromo, promoError } from "@/lib/server/promo";
import { listingHref } from "@/lib/server/cards";
import { AppError } from "@/lib/server/errors";
import { guestHref, guestLocale } from "@/lib/server/guest-locale";
import { privateMetadata } from "@/lib/server/guest-metadata";
import { listingPage } from "@/lib/server/listing-page";
import { publicOrgId } from "@/lib/server/org";
import { toSearchParams } from "@/lib/search/params";
import { listingPaymentRule } from "@/lib/server/payments/settings";
import { planFor } from "@/lib/server/payments/checkout";
import { toISODate } from "@/lib/search/params";
import { paymentsProvider } from "@/lib/payments";
import type { BookingPlan } from "@/lib/payments/amounts";
import type { Tier } from "@/lib/payments/cancellation";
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
  // The server's refusals are written in French; the other languages have one text per error code.
  const refusal = (e: AppError) => (locale === "fr" ? e.message : (errors[e.code] ?? errors.fallback));
  if (parsed.success) {
    try {
      quote = await quoteStay(orgId, id, parsed.data);
      if (!quote.available) problem = t.unavailable;
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      problem = refusal(e);
    }
  }
  // V2-3: a promo code typed by the guest (?promo=), checked here for the breakdown and again when the request is sent.
  const promoRaw = (sp.get("promo") ?? "").trim().slice(0, 40);
  let promo: { code: string; discountCents: number } | null = null;
  let promoProblem: string | null = null;
  if (promoRaw && quote && !problem) {
    const day = todayInTimeZone(MARRAKECH_TIMEZONE).toISOString().slice(0, 10);
    const e = await evaluatePromo(db, orgId, promoRaw, { listingId: id, nights: quote.nights, stayCents: quote.stayCents, guestId: user.id, today: day });
    if (e.ok) promo = { code: e.code, discountCents: e.discountCents };
    else promoProblem = refusal(promoError(e.reason));
  }

  // V2-1: the payment step, when the organization (and this home) asks for online payment.
  let payment: PaymentStep | null = null;
  if (quote && !problem && parsed.success) {
    const own = await db.listing.findFirst({ where: { id, organizationId: orgId }, select: { paymentMode: true, cancellationPolicy: true, place: { select: { timezone: true } } } });
    if (own) {
      const rule = await listingPaymentRule(orgId, own);
      if (rule.mode !== "NONE") {
        const total = quote.totalCents - (promo?.discountCents ?? 0);
        const today = toISODate(todayInTimeZone(own.place.timezone));
        payment = { plan: planFor(total, rule.mode, rule.settings, quote.checkIn, today), depositBps: rule.settings.depositBps, requireForConfirmation: rule.settings.requireForConfirmation, tiers: rule.settings.cancellationTiers[rule.policy], simulated: paymentsProvider().name === "simulated" };
      }
    }
  }

  const title = pickTranslated(l.title, l.titleTranslations, locale).text;
  return (
    <GuestShell locale={locale}>
      <Header variant="compact" />
      <PageBand
        width="form"
        eyebrow={
          <Link href={back} className="normal-case tracking-normal underline underline-offset-2">
            {t.back}
          </Link>
        }
        title={<h1 className={BAND_TITLE}>{t.title}</h1>}
      />
      <main className="gutter mx-auto min-h-[60vh] max-w-[960px] pb-16 pt-10" data-testid="booking-request">
        <div className="grid gap-10 md:grid-cols-[minmax(0,1fr)_340px]">
          <div>
            {problem || !quote || !parsed.success ? (
              <div role="alert" className="rounded-xl border border-error/40 bg-sand p-6">
                <p className="font-semibold">{t.cannotSend}</p>
                <p className="mt-1 text-ink-muted">{problem}</p>
                <Link href={back} className="mt-4 inline-flex h-11 items-center rounded-pill border border-ink px-5 font-semibold">
                  {t.otherDates}
                </Link>
              </div>
            ) : (
              <Request l={l} quote={quote} input={parsed.data} locale={locale} m={m} promo={promo} promoProblem={promoProblem} promoRaw={promoRaw} sp={sp} promoAction={await guestHref(`/logements/${encodeURIComponent(id)}/reserver`)} payment={payment} />
            )}
          </div>
          <aside className="h-fit overflow-hidden rounded-xl border border-line-soft bg-white shadow-card md:sticky md:top-28">
            {l.photos[0] && (
              <div className="relative aspect-[4/3] bg-line-soft">
                <Image src={l.photos[0].url} alt="" fill sizes="340px" className="object-cover" />
              </div>
            )}
            <div className="p-5">
              <p className="font-display text-title-s font-semibold">{title}</p>
              <p className="text-caption text-ink-muted">{fill(t.place, { place: placeName(l.place, locale) })}</p>
            </div>
          </aside>
        </div>
      </main>
      <Footer />
    </GuestShell>
  );
}

interface PaymentStep {
  plan: BookingPlan;
  depositBps: number;
  requireForConfirmation: boolean;
  tiers: Tier[];
  simulated: boolean;
}

/** « 100 % remboursé jusqu'à 5 jour(s) avant l'arrivée, 50 % … ; au-delà, rien n'est remboursé ». */
function policyText(tiers: readonly Tier[], t: SiteMessages["pages"]["payment"]): string {
  const parts = tiers.filter((x) => x.refundBps > 0).map((x) => fill(t.policyTier, { refund: String(x.refundBps / 100).replace(".", ","), days: x.days }));
  return [...parts, t.policyAfter].join(", ");
}

function Request({
  l,
  payment,
  quote,
  input,
  locale,
  m,
  promo,
  promoProblem,
  promoRaw,
  sp,
  promoAction,
}: {
  l: NonNullable<Awaited<ReturnType<typeof listingPage>>>;
  quote: Quote;
  input: ReturnType<typeof stayInputSchema.parse>;
  locale: GuestLocale;
  m: SiteMessages;
  promo: { code: string; discountCents: number } | null;
  promoProblem: string | null;
  promoRaw: string;
  sp: URLSearchParams;
  promoAction: string;
  payment: PaymentStep | null;
}) {
  const t = m.pages.booking;
  const pt = m.pages.payment;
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
    discountCents: promo?.discountCents ?? 0,
  });
  const n = plural(m.ui.counts.nights, s.nights, locale);
  const price = (cents: number) => guestPrice(cents, locale);
  return (
    <div className="space-y-8">
      <section aria-labelledby="trip">
        <h2 id="trip" className="mb-3 font-display text-title font-semibold">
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
        <h2 id="price" className="mb-3 font-display text-title font-semibold">
          {t.priceDetail}
        </h2>
        <dl className="space-y-2" data-testid="request-breakdown">
          <Line
            label={s.uniformNightlyCents !== null ? fill(x.nightsAt, { price: price(s.uniformNightlyCents), nights: n }) : fill(x.nightsAverage, { nights: n, price: price(s.averageNightlyCents) })}
            amount={price(s.stayCents)}
          />
          {s.discountCents > 0 && promo && <Line label={fill(t.promoLine, { code: promo.code })} amount={`−${price(s.discountCents)}`} testId="request-discount" />}
          {s.cleaningFeeCents > 0 && <Line label={x.cleaning} amount={price(s.cleaningFeeCents)} />}
          <Line label={x.total} amount={price(s.totalCents)} strong testId="request-total" />
          {s.touristTaxCents !== null && <Line label={t.taxLine} amount={price(s.touristTaxCents)} />}
        </dl>
        {/* The price is in dirhams; euros, pounds and dollars are an indicative equivalent (lib/i18n/currency.ts). */}
        <p className="mt-2 text-caption text-ink-muted" data-testid="indicative-total">
          {fill(t.indicative, { amounts: indicativeLine(s.grandTotalCents, indicativeRates({ eurRateMicros: l.eurRateMicros }), locale) })}
        </p>
      </section>
      <form method="get" action={promoAction} className="space-y-2" data-testid="promo-form">
        {[...sp.entries()]
          .filter(([k]) => k !== "promo")
          .map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
        <label htmlFor="promo" className="block font-semibold">
          {t.promoLabel}
        </label>
        <div className="flex gap-2">
          <input
            id="promo"
            name="promo"
            defaultValue={promoRaw}
            maxLength={40}
            autoComplete="off"
            aria-invalid={promoProblem ? true : undefined}
            aria-describedby={promoProblem ? "promo-problem" : undefined}
            className="h-11 w-full max-w-[240px] rounded-sm border border-ink-faint bg-white px-3 uppercase outline-none focus:border-ink focus:ring-1 focus:ring-ink"
          />
          <button type="submit" className="h-11 rounded-sm border border-ink px-4 font-semibold hover:bg-surface-2">
            {t.promoApply}
          </button>
        </div>
        {promoProblem && (
          <p id="promo-problem" role="alert" className="text-error" data-testid="promo-problem">
            {promoProblem}
          </p>
        )}
      </form>
      <section aria-labelledby="terms" className="space-y-2 text-ink-muted">
        <h2 id="terms" className="font-display text-title font-semibold text-ink">
          {t.before}
        </h2>
        {payment ? (
          <>
            <p>{payment.requireForConfirmation ? pt.requireNote : pt.laterNote}</p>
            <p data-testid="payment-policy">{fill(pt.policy, { rules: policyText(payment.tiers, pt) })}</p>
          </>
        ) : (
          <>
            <p>{t.noPayment}</p>
            <p>{t.cancellation}</p>
          </>
        )}
      </section>
      {payment && (
        <section aria-labelledby="payment" className="space-y-1" data-testid="payment-step">
          <h2 id="payment" className="font-display text-title font-semibold">
            {pt.stepTitle}
          </h2>
          {payment.plan.mode === "DEPOSIT" ? (
            <>
              <p className="font-semibold" data-testid="payment-now">
                {fill(pt.deposit, { amount: guestMad(payment.plan.depositCents, locale), percent: String(payment.depositBps / 100).replace(".", ",") })}
              </p>
              <p className="text-ink-muted" data-testid="payment-balance">
                {fill(pt.balance, { amount: guestMad(payment.plan.balanceCents, locale), date: guestIsoDate(payment.plan.balanceDueOn!, locale) })}
              </p>
            </>
          ) : (
            <p className="font-semibold" data-testid="payment-now">
              {fill(pt.full, { amount: guestMad(payment.plan.totalCents, locale) })}
            </p>
          )}
          {payment.simulated && <p className="text-caption text-ink-muted">{pt.simulated}</p>}
        </section>
      )}
      <ConfirmRequest
        input={{ listingId: l.id, checkIn: quote.checkIn, checkOut: quote.checkOut, adults: input.adults, children: input.children, infants: input.infants, pets: input.pets, promoCode: promo?.code ?? null }}
        payLabel={payment ? fill(payment.plan.mode === "DEPOSIT" ? pt.payDeposit : pt.payFull, { amount: guestMad(payment.plan.depositCents, locale) }) : null}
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
