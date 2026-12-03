"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { LocaleLink as Link, useSiteI18n } from "@/components/i18n/SiteI18n";
import { GuestsPicker } from "@/components/search/GuestsPicker";
import { guestsText } from "@/components/search/summary";
import { cn } from "@/lib/cn";
import { indicativeLine, type IndicativeRates } from "@/lib/i18n/currency";
import { guestIsoDate, guestLongDay, guestMonth, guestPrice, guestPriceNumber, guestWeekdays } from "@/lib/i18n/format";
import type { GuestLocale } from "@/lib/i18n/locales";
import type { SiteUi } from "@/lib/i18n/site";
import { checkStay, MAX_STAY_NIGHTS, staySummary, type PublicNight, type TaxVersions } from "@/lib/listing/stay";
import { addNights } from "@/lib/pricing/engine";
import { fromISODate, toSearchParams, type GuestCounts } from "@/lib/search/params";

export interface StayPlannerProps {
  listingId: string;
  maxGuests: number;
  petsAllowed: boolean;
  basePriceCents: number;
  cleaningFeeCents: number;
  listingMinNights: number;
  nights: PublicNight[];
  tax: TaxVersions;
  eurRateMicros: number | null;
  /** Indicative EUR, GBP and USD rates (lib/i18n/currency.ts): display only, the price is in dirhams. */
  rates: IndicativeRates;
  initial: { checkin?: string; checkout?: string; guests: GuestCounts };
}

/**
 * The listing page's calendar and booking card (V2-3): the central calendar's free nights with their prices, the
 * breakdown of the chosen stay (lib/listing/stay.ts, the same numbers as the server's quote) and the button into the
 * direct booking request (/logements/[id]/reserver). No payment here (V2).
 */
export function StayPlanner(p: StayPlannerProps) {
  const { t, locale, fill, plural } = useSiteI18n();
  const x = t.planner;
  const date = (iso: string) => guestIsoDate(iso, locale);
  const price = (cents: number) => guestPrice(cents, locale);
  const nightsText = (n: number) => plural(t.counts.nights, n);
  const byDate = useMemo(() => new Map(p.nights.map((n) => [n.date, n])), [p.nights]);
  const valid = (ci?: string, co?: string) => !!ci && !!co && checkStay(p.nights, ci, co).ok;
  const [checkIn, setCheckIn] = useState<string | undefined>(valid(p.initial.checkin, p.initial.checkout) ? p.initial.checkin : undefined);
  const [checkOut, setCheckOut] = useState<string | undefined>(valid(p.initial.checkin, p.initial.checkout) ? p.initial.checkout : undefined);
  const [guests, setGuests] = useState<GuestCounts>({ ...p.initial.guests, adults: Math.max(1, p.initial.guests.adults) });
  const [guestsOpen, setGuestsOpen] = useState(false);
  const first = p.nights[0]?.date ?? "";
  const [month, setMonth] = useState(() => (checkIn ?? first).slice(0, 7));
  const months = useMemo(() => [...new Set(p.nights.map((n) => n.date.slice(0, 7)))], [p.nights]);

  const check = checkIn && checkOut ? checkStay(p.nights, checkIn, checkOut) : null;
  const summary =
    check?.ok && checkIn && checkOut
      ? staySummary({
          listingId: p.listingId,
          checkIn,
          checkOut,
          nightPrices: check.nights.map((n) => ({ date: n.date, priceCents: n.priceCents })),
          cleaningFeeCents: p.cleaningFeeCents,
          guests,
          tax: p.tax,
          eurRateMicros: p.eurRateMicros,
        })
      : null;
  const guestError =
    guests.adults + guests.children > p.maxGuests
      ? fill(x.tooManyGuests, { max: p.maxGuests })
      : guests.pets > 0 && !p.petsAllowed
        ? x.noPets
        : null;

  /** A day can be clicked as an arrival, or, once an arrival is chosen, as a departure that makes a bookable stay. */
  const departureOk = (date: string) => !!checkIn && !checkOut && date > checkIn && checkStay(p.nights, checkIn, date).ok;
  const choose = (date: string) => {
    if (departureOk(date)) {
      setCheckOut(date);
      return;
    }
    if (byDate.get(date)?.arrival) {
      setCheckIn(date);
      setCheckOut(undefined);
    }
  };
  const pickingDeparture = !!checkIn && !checkOut;
  const minHint = checkIn && pickingDeparture ? (byDate.get(checkIn)?.minNights ?? p.listingMinNights) : null;

  const shown = months.indexOf(month) < 0 ? 0 : months.indexOf(month);
  const visible = months.slice(shown, shown + 2);
  const request =
    summary && !guestError && checkIn && checkOut
      ? `/logements/${encodeURIComponent(p.listingId)}/reserver?${toSearchParams({ checkin: checkIn, checkout: checkOut, ...guests }).toString()}`
      : null;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div>
        <div className="mb-4 flex items-center justify-between gap-4">
          <p className="text-ink-muted" aria-live="polite" data-testid="calendar-hint">
            {pickingDeparture
              ? fill(minHint && minHint > 1 ? x.hintDepartureMin : x.hintDeparture, { date: date(checkIn!), min: minHint ?? 1 })
              : checkIn && checkOut
                ? fill(x.hintChosen, { from: date(checkIn), to: date(checkOut) })
                : x.hintArrival}
          </p>
          <div className="flex shrink-0 gap-2">
            <NavButton label={x.previousMonth} disabled={shown === 0} onClick={() => setMonth(months[shown - 1])}>
              <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
            </NavButton>
            <NavButton label={x.nextMonth} disabled={shown >= months.length - 1} onClick={() => setMonth(months[shown + 1])}>
              <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </NavButton>
          </div>
        </div>
        <div className="grid gap-8 md:grid-cols-2">
          {visible.map((m, i) => (
            <Month
              key={m}
              month={m}
              locale={locale}
              texts={x.day}
              className={i === 1 ? "hidden md:block" : undefined}
              byDate={byDate}
              checkIn={checkIn}
              checkOut={checkOut}
              enabled={(d) => departureOk(d) || !!byDate.get(d)?.arrival}
              isDeparture={departureOk}
              onPick={choose}
            />
          ))}
        </div>
        <p className="mt-4 text-caption text-ink-muted">{x.legend}</p>
      </div>

      <aside aria-labelledby="booking-card-title" className="h-fit rounded-xl border border-line-soft bg-white p-6 shadow-card lg:sticky lg:top-28" data-testid="booking-card">
        <h3 id="booking-card-title" className="font-display text-title font-semibold">
          {summary ? (
            <>
              {price(summary.totalCents)} <span className="text-body font-normal text-ink-muted">{fill(x.totalFor, { nights: nightsText(summary.nights) })}</span>
            </>
          ) : (
            <>
              {fill(x.from, { price: price(p.basePriceCents) })} <span className="text-body font-normal text-ink-muted">{x.perNight}</span>
            </>
          )}
        </h3>

        <dl className="mt-4 grid grid-cols-2 overflow-hidden rounded-sm border border-ink-faint">
          <div className="border-e border-ink-faint p-3">
            <dt className="text-micro font-semibold uppercase">{x.arrival}</dt>
            <dd data-testid="chosen-checkin">{checkIn ? date(checkIn) : "—"}</dd>
          </div>
          <div className="p-3">
            <dt className="text-micro font-semibold uppercase">{x.departure}</dt>
            <dd data-testid="chosen-checkout">{checkOut ? date(checkOut) : "—"}</dd>
          </div>
        </dl>
        {checkIn && (
          <button
            type="button"
            className="mt-2 text-caption font-semibold underline underline-offset-2"
            onClick={() => {
              setCheckIn(undefined);
              setCheckOut(undefined);
            }}
          >
            {x.clearDates}
          </button>
        )}

        <div className="mt-4">
          <button
            type="button"
            aria-expanded={guestsOpen}
            aria-controls="stay-guests"
            onClick={() => setGuestsOpen((o) => !o)}
            className="flex w-full items-center justify-between rounded-sm border border-ink-faint p-3 text-start"
          >
            <span>
              <span className="block text-micro font-semibold uppercase">{x.guests}</span>
              {guestsText(guests, t.counts, locale)}
            </span>
            <span className="text-caption font-semibold underline">{guestsOpen ? x.close : x.edit}</span>
          </button>
          {guestsOpen && (
            <div id="stay-guests" className="mt-2 rounded-sm border border-line px-4">
              <GuestsPicker value={guests} onChange={(g) => setGuests({ ...g, adults: Math.max(1, g.adults) })} />
            </div>
          )}
          {guestError && (
            <p role="alert" className="mt-2 text-caption text-error">
              {guestError}
            </p>
          )}
        </div>

        {check && !check.ok && (
          <p role="alert" className="mt-4 text-caption text-error">
            {fill(x.reasons[check.reason], { max: MAX_STAY_NIGHTS, min: check.minNights ?? 0 })}
          </p>
        )}

        {summary && <Breakdown s={summary} rates={p.rates} locale={locale} x={x} nights={nightsText(summary.nights)} />}

        {request ? (
          <Link
            href={request}
            className="mt-6 flex h-12 w-full items-center justify-center rounded-pill bg-brand font-semibold text-white hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-deep"
          >
            {x.request}
          </Link>
        ) : (
          <button type="button" disabled className="mt-6 h-12 w-full cursor-not-allowed rounded-pill bg-brand/40 font-semibold text-white">
            {x.request}
          </button>
        )}
        <p className="mt-3 text-center text-caption text-ink-muted">{x.noPayment}</p>
      </aside>
    </div>
  );
}

function Breakdown({ s, rates, locale, x, nights: n }: { s: NonNullable<ReturnType<typeof staySummary>>; rates: IndicativeRates; locale: GuestLocale; x: SiteUi["planner"]; nights: string }) {
  const { fill } = useSiteI18n();
  const price = (cents: number) => guestPrice(cents, locale);
  return (
    <div className="mt-6" data-testid="price-breakdown">
      <dl className="space-y-3">
        <Row
          label={s.uniformNightlyCents !== null ? fill(x.nightsAt, { price: price(s.uniformNightlyCents), nights: n }) : fill(x.nightsAverage, { nights: n, price: price(s.averageNightlyCents) })}
          amount={price(s.stayCents)}
        />
        {s.cleaningFeeCents > 0 && <Row label={x.cleaning} amount={price(s.cleaningFeeCents)} />}
        {s.serviceFeeCents > 0 && <Row label={x.serviceFee} amount={price(s.serviceFeeCents)} />}
        <Row label={x.total} amount={price(s.totalCents)} strong testId="stay-total" />
        {s.touristTaxCents !== null && (
          <>
            <Row label={x.tax} amount={price(s.touristTaxCents)} hint={x.taxHint} />
            <Row label={x.grandTotal} amount={price(s.grandTotalCents)} strong testId="grand-total" />
          </>
        )}
      </dl>
      {/* The price is in dirhams; euros, pounds and dollars are an indicative equivalent (lib/i18n/currency.ts). */}
      <p className="mt-2 text-end text-caption text-ink-muted" data-testid="indicative-total">
        {fill(x.indicative, { amounts: indicativeLine(s.grandTotalCents, rates, locale) })}
      </p>
    </div>
  );
}

function Row({ label, amount, strong, hint, testId }: { label: string; amount: string; strong?: boolean; hint?: string; testId?: string }) {
  return (
    <div className={cn("flex items-start justify-between gap-4", strong && "border-t border-line pt-3 font-semibold")}>
      <dt>
        {label}
        {hint && <span className="block text-caption font-normal text-ink-muted">{hint}</span>}
      </dt>
      <dd className="shrink-0 tabular-nums" data-testid={testId}>
        {amount}
      </dd>
    </div>
  );
}

function NavButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-11 place-items-center rounded-full border border-line hover:border-ink disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function Month({
  month,
  locale,
  texts,
  className,
  byDate,
  checkIn,
  checkOut,
  enabled,
  isDeparture,
  onPick,
}: {
  month: string;
  locale: GuestLocale;
  texts: SiteUi["planner"]["day"];
  className?: string;
  byDate: Map<string, PublicNight>;
  checkIn?: string;
  checkOut?: string;
  enabled: (date: string) => boolean;
  isDeparture: (date: string) => boolean;
  onPick: (date: string) => void;
}) {
  const start = `${month}-01`;
  const lead = (fromISODate(start).getUTCDay() + 6) % 7; // Monday first
  const daysInMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => addNights(start, i))];
  const weeks = Array.from({ length: Math.ceil(cells.length / 7) }, (_, w) => cells.slice(w * 7, w * 7 + 7));
  const { fill } = useSiteI18n();
  const title = guestMonth(fromISODate(start), locale);
  const weekdays = guestWeekdays(locale);
  return (
    <div className={className}>
      <h4 className="mb-3 text-center font-semibold first-letter:uppercase">{title}</h4>
      <table className="w-full table-fixed border-collapse" aria-label={title}>
        <thead>
          <tr>
            {weekdays.map((d) => (
              <th key={d} scope="col" className="pb-2 text-micro font-medium text-ink-muted">
                {d}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, w) => (
            <tr key={w}>
              {Array.from({ length: 7 }, (_, i) => week[i] ?? null).map((date, i) => {
                if (!date) return <td key={i} />;
                const night = byDate.get(date);
                const on = enabled(date);
                const selected = date === checkIn || date === checkOut;
                const inRange = !!checkIn && !!checkOut && date > checkIn && date < checkOut;
                const departure = isDeparture(date);
                const state = date === checkIn ? texts.chosenArrival : date === checkOut ? texts.chosenDeparture : !night ? texts.outOfCalendar : !night.free ? texts.unavailable : null;
                const label = [
                  guestLongDay(fromISODate(date), locale),
                  night?.free ? fill(texts.priceNight, { price: guestPrice(night.priceCents, locale) }) : null,
                  night && night.minNights > 1 ? fill(texts.minNights, { min: night.minNights }) : null,
                  state,
                  on && !selected ? (departure ? texts.asDeparture : texts.asArrival) : null,
                ]
                  .filter(Boolean)
                  .join(locale === "ar" ? "، " : ", ");
                return (
                  <td key={date} className="p-0.5">
                    <button
                      type="button"
                      disabled={!on && !selected}
                      aria-pressed={selected || inRange}
                      aria-label={label}
                      data-date={date}
                      onClick={() => onPick(date)}
                      className={cn(
                        "flex h-14 w-full flex-col items-center justify-center rounded-sm text-caption leading-tight",
                        "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand",
                        selected && "bg-brand text-white",
                        inRange && "bg-brand-tint text-brand-deep",
                        !selected && !inRange && on && "hover:ring-1 hover:ring-brand",
                        !on && !selected && "cursor-default text-ink-faint",
                        night && !night.free && !selected && "line-through",
                      )}
                    >
                      <span className="font-semibold">{Number(date.slice(8))}</span>
                      {night?.free && <span className={cn("text-[11px]", selected ? "text-white" : "text-ink-muted")}>{guestPriceNumber(night.priceCents, locale)}</span>}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
