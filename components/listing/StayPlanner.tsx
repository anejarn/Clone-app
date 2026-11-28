"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { GuestsPicker } from "@/components/search/GuestsPicker";
import { cn } from "@/lib/cn";
import { formatDate, formatPrice } from "@/lib/format";
import { checkStay, formatEur, MAX_STAY_NIGHTS, staySummary, type PublicNight, type StayCheck, type TaxVersions } from "@/lib/listing/stay";
import { addNights } from "@/lib/pricing/engine";
import { fromISODate, guestsSummary, toSearchParams, type GuestCounts } from "@/lib/search/params";

const WEEKDAYS = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."];
const MONTH = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
const LONG_DAY = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Whole dirhams without the unit, for the calendar's cells: 120_000 → "1 200". */
const cellPrice = (cents: number) => formatPrice(cents).replace(/ MAD$/, "");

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
  initial: { checkin?: string; checkout?: string; guests: GuestCounts };
}

const REASON: Record<Exclude<StayCheck, { ok: true }>["reason"], (c: Extract<StayCheck, { ok: false }>) => string> = {
  NO_ARRIVAL: () => "Pas d'arrivée possible ce jour-là. Choisissez une autre date.",
  TAKEN: () => "Une partie de ces nuits est déjà prise. Choisissez d'autres dates.",
  OUT_OF_CALENDAR: () => "Ces dates sont hors du calendrier ouvert à la réservation.",
  INVALID_DATES: () => "Le départ doit être après l'arrivée.",
  TOO_LONG: () => `Un séjour dure ${MAX_STAY_NIGHTS} nuits au maximum.`,
  MIN_NIGHTS: (c) => `Ces dates demandent un séjour de ${c.minNights} nuits minimum.`,
};

/**
 * The listing page's calendar and booking card (V2-3): the central calendar's free nights with their prices, the
 * breakdown of the chosen stay (lib/listing/stay.ts, the same numbers as the server's quote) and the button into the
 * direct booking request (/logements/[id]/reserver). No payment here (V2).
 */
export function StayPlanner(p: StayPlannerProps) {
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
      ? `Ce logement accueille ${p.maxGuests} voyageurs au maximum.`
      : guests.pets > 0 && !p.petsAllowed
        ? "Les animaux ne sont pas acceptés dans ce logement."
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
              ? `Arrivée le ${formatDate(fromISODate(checkIn!))} : choisissez le départ${minHint && minHint > 1 ? ` (${minHint} nuits minimum)` : ""}.`
              : checkIn && checkOut
                ? `Du ${formatDate(fromISODate(checkIn))} au ${formatDate(fromISODate(checkOut))}.`
                : "Choisissez la date d'arrivée."}
          </p>
          <div className="flex shrink-0 gap-2">
            <NavButton label="Mois précédent" disabled={shown === 0} onClick={() => setMonth(months[shown - 1])}>
              <ChevronLeft aria-hidden className="size-4" />
            </NavButton>
            <NavButton label="Mois suivant" disabled={shown >= months.length - 1} onClick={() => setMonth(months[shown + 1])}>
              <ChevronRight aria-hidden className="size-4" />
            </NavButton>
          </div>
        </div>
        <div className="grid gap-8 md:grid-cols-2">
          {visible.map((m, i) => (
            <Month
              key={m}
              month={m}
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
        <p className="mt-4 text-caption text-ink-muted">
          Prix de la nuit en dirhams, ménage non compris. Jours barrés : déjà réservés ou réservés à la préparation du logement.
        </p>
      </div>

      <aside aria-labelledby="booking-card-title" className="h-fit rounded-lg border border-line p-6 shadow-e1 lg:sticky lg:top-28" data-testid="booking-card">
        <h3 id="booking-card-title" className="text-title-s font-semibold">
          {summary ? (
            <>
              {formatPrice(summary.totalCents)} <span className="text-body font-normal text-ink-muted">pour {summary.nights} nuit{summary.nights > 1 ? "s" : ""}</span>
            </>
          ) : (
            <>
              Dès {formatPrice(p.basePriceCents)} <span className="text-body font-normal text-ink-muted">la nuit</span>
            </>
          )}
        </h3>

        <dl className="mt-4 grid grid-cols-2 overflow-hidden rounded-sm border border-ink-faint">
          <div className="border-r border-ink-faint p-3">
            <dt className="text-micro font-semibold uppercase">Arrivée</dt>
            <dd data-testid="chosen-checkin">{checkIn ? formatDate(fromISODate(checkIn)) : "—"}</dd>
          </div>
          <div className="p-3">
            <dt className="text-micro font-semibold uppercase">Départ</dt>
            <dd data-testid="chosen-checkout">{checkOut ? formatDate(fromISODate(checkOut)) : "—"}</dd>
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
            Effacer les dates
          </button>
        )}

        <div className="mt-4">
          <button
            type="button"
            aria-expanded={guestsOpen}
            aria-controls="stay-guests"
            onClick={() => setGuestsOpen((o) => !o)}
            className="flex w-full items-center justify-between rounded-sm border border-ink-faint p-3 text-left"
          >
            <span>
              <span className="block text-micro font-semibold uppercase">Voyageurs</span>
              {guestsSummary(guests)}
            </span>
            <span className="text-caption font-semibold underline">{guestsOpen ? "Fermer" : "Modifier"}</span>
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
            {REASON[check.reason](check)}
          </p>
        )}

        {summary && <Breakdown s={summary} />}

        {request ? (
          <Link
            href={request}
            className="mt-6 flex h-12 w-full items-center justify-center rounded-sm bg-brand font-semibold text-white hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-deep"
          >
            Demander à réserver
          </Link>
        ) : (
          <button type="button" disabled className="mt-6 h-12 w-full cursor-not-allowed rounded-sm bg-brand/40 font-semibold text-white">
            Demander à réserver
          </button>
        )}
        <p className="mt-3 text-center text-caption text-ink-muted">Aucun paiement en ligne à cette étape.</p>
      </aside>
    </div>
  );
}

function Breakdown({ s }: { s: NonNullable<ReturnType<typeof staySummary>> }) {
  const n = `${s.nights} nuit${s.nights > 1 ? "s" : ""}`;
  return (
    <div className="mt-6" data-testid="price-breakdown">
      <dl className="space-y-3">
        <Row label={s.uniformNightlyCents !== null ? `${formatPrice(s.uniformNightlyCents)} × ${n}` : `${n} (en moyenne ${formatPrice(s.averageNightlyCents)})`} cents={s.stayCents} />
        {s.cleaningFeeCents > 0 && <Row label="Ménage de fin de séjour" cents={s.cleaningFeeCents} />}
        {s.serviceFeeCents > 0 && <Row label="Frais de service" cents={s.serviceFeeCents} />}
        <Row label="Total du séjour" cents={s.totalCents} strong testId="stay-total" />
        {s.touristTaxCents !== null && (
          <>
            <Row label="Taxe de séjour (estimation)" cents={s.touristTaxCents} hint="Collectée pour la commune, en plus du séjour." />
            <Row label="Total estimé, taxe comprise" cents={s.grandTotalCents} strong testId="grand-total" />
          </>
        )}
      </dl>
      {s.grandTotalEurCents !== null && (
        <p className="mt-2 text-right text-caption text-ink-muted" data-testid="eur-total">
          Soit environ {formatEur(s.grandTotalEurCents)}, à titre indicatif
        </p>
      )}
    </div>
  );
}

function Row({ label, cents, strong, hint, testId }: { label: string; cents: number; strong?: boolean; hint?: string; testId?: string }) {
  return (
    <div className={cn("flex items-start justify-between gap-4", strong && "border-t border-line pt-3 font-semibold")}>
      <dt>
        {label}
        {hint && <span className="block text-caption font-normal text-ink-muted">{hint}</span>}
      </dt>
      <dd className="shrink-0 tabular-nums" data-testid={testId}>
        {formatPrice(cents)}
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
  className,
  byDate,
  checkIn,
  checkOut,
  enabled,
  isDeparture,
  onPick,
}: {
  month: string;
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
  const title = MONTH.format(fromISODate(start));
  return (
    <div className={className}>
      <h4 className="mb-3 text-center font-semibold first-letter:uppercase">{title}</h4>
      <table className="w-full table-fixed border-collapse" aria-label={title}>
        <thead>
          <tr>
            {WEEKDAYS.map((d) => (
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
                const state = date === checkIn ? "arrivée choisie" : date === checkOut ? "départ choisi" : !night ? "hors calendrier" : !night.free ? "indisponible" : null;
                const label = [
                  LONG_DAY.format(fromISODate(date)),
                  night?.free ? `${formatPrice(night.priceCents)} la nuit` : null,
                  night && night.minNights > 1 ? `${night.minNights} nuits minimum` : null,
                  state,
                  on && !selected ? (departure ? "possible en départ" : "possible en arrivée") : null,
                ]
                  .filter(Boolean)
                  .join(", ");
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
                      {night?.free && <span className={cn("text-[11px]", selected ? "text-white" : "text-ink-muted")}>{cellPrice(night.priceCents)}</span>}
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
