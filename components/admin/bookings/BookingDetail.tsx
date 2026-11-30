import type { ReactNode } from "react";
import { parseDay } from "@/lib/admin/calendar";
import type { StaffLocale, StaffMessages } from "@/lib/i18n/staff";
import { dateText, dateTimeText, fill, isolate, plural, priceText } from "@/lib/i18n/staff/text";
import type { StaffBookingView } from "@/lib/server/admin/bookings";
import { SourceBadge } from "./SourceBadge";

type B = StaffMessages["bookings"];
/** What a booking's block reads, in the member's language (lib/i18n/staff `bookings`, `common`), passed by the page. */
export type BookingTexts = Pick<B, "source" | "status" | "channel" | "ownerBlock" | "adults" | "children" | "infants" | "pets" | "detail"> & {
  noName: string;
  nights: { one: string; other: string };
};

/** The texts of BookingDetail from the member's catalog (server side). */
export function bookingTexts(t: StaffMessages): BookingTexts {
  const b = t.bookings;
  return { source: b.source, status: b.status, channel: b.channel, ownerBlock: b.ownerBlock, adults: b.adults, children: b.children, infants: b.infants, pets: b.pets, detail: b.detail, noName: t.common.guestNoName, nights: t.common.nights };
}

const day = (s: string, locale: StaffLocale) => dateText(parseDay(s)!, locale);

/** "2 adultes, 1 enfant, 1 animal". */
export function guestsLabel(b: Pick<StaffBookingView, "adults" | "children" | "infants" | "pets">, t: BookingTexts, locale: StaffLocale): string {
  const parts = [plural(t.adults, b.adults, locale)];
  if (b.children) parts.push(plural(t.children, b.children, locale));
  if (b.infants) parts.push(plural(t.infants, b.infants, locale));
  if (b.pets) parts.push(plural(t.pets, b.pets, locale));
  return parts.join(locale === "ar" ? "، " : ", ");
}

/** Who the booking is for, in one line: the guest's name, or the source for an owner block (French by default). */
export function bookingTitle(b: Pick<StaffBookingView, "source" | "guestName">, t?: Pick<BookingTexts, "ownerBlock" | "noName">): string {
  if (b.source === "OWNER") return t?.ownerBlock ?? "Blocage propriétaire";
  return b.guestName ?? t?.noName ?? "Voyageur sans nom";
}

/**
 * Everything the team reads about a booking: dates, nights, source and platform code, guest and contacts, and the
 * amounts when the view carries them (ADMIN only: an agent's view has no `amounts` at all). Same block in the
 * calendar's panel and on the booking's page.
 */
export function BookingDetail({ booking: b, t, locale }: { booking: StaffBookingView; t: BookingTexts; locale: StaffLocale }) {
  const d = t.detail;
  const owner = b.source === "OWNER";
  return (
    <div className="space-y-4" data-testid="booking-detail">
      <div className="flex flex-wrap items-center gap-2">
        <SourceBadge source={b.source} label={t.source[b.source]} />
        <span
          className={`rounded-pill px-2.5 py-0.5 text-caption font-medium ${b.status === "CANCELLED" ? "bg-[#fdecea] text-error" : "bg-brand-tint text-brand-deep"}`}
          data-status={b.status}
        >
          {owner && b.status === "CONFIRMED" ? d.active : t.status[b.status]}
        </span>
      </div>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
        <Item label={d.property}>
          {b.listingTitle}
          <span className="block text-caption text-ink-muted">{b.placeName}</span>
        </Item>
        <Item label={d.dates}>
          <span data-testid="booking-dates">
            {fill(d.stay, { from: day(b.checkIn, locale), to: day(b.checkOut, locale) })}
          </span>
          <span className="block text-caption text-ink-muted">{plural(t.nights, b.nights, locale)}</span>
        </Item>
        {b.externalRef && (
          <Item label={d.platformRef}>
            <span className="font-mono" data-testid="booking-ref">
              {b.externalRef}
            </span>
          </Item>
        )}
        {!owner && (
          <>
            <Item label={d.guest}>
              {b.guestName ?? <span className="text-ink-muted">{d.notGiven}</span>}
              {b.hasGuestAccount && <span className="block text-caption text-ink-muted">{d.guestAccount}</span>}
            </Item>
            <Item label={d.phone}>
              {b.guestPhone ? (
                <a href={`tel:${b.guestPhone.replace(/[^\d+]/g, "")}`} className="underline underline-offset-2">
                  {b.guestPhone}
                </a>
              ) : (
                <span className="text-ink-muted">—</span>
              )}
            </Item>
            <Item label={d.email}>{b.guestEmail ? <span className="break-all">{b.guestEmail}</span> : <span className="text-ink-muted">—</span>}</Item>
            <Item label={d.travelers}>{guestsLabel(b, t, locale)}</Item>
            {b.channel && <Item label={d.receivedBy}>{t.channel[b.channel]}</Item>}
          </>
        )}
        {"amounts" in b && !owner && (
          <Item label={d.amount}>
            {b.amounts ? (
              <span data-testid="booking-amounts">
                <span className="font-semibold">{priceText(b.amounts.totalCents, locale)}</span>
                <span className="block text-caption text-ink-muted">
                  {fill(d.perNight, { price: priceText(b.amounts.nightlyCents, locale) })}
                  {b.source !== "DIRECT" ? d.average : ""} · {fill(d.cleaning, { price: priceText(b.amounts.cleaningFeeCents, locale) })}
                </span>
              </span>
            ) : (
              <span className="text-ink-muted">{d.notKnown}</span>
            )}
          </Item>
        )}
        {b.platformAmount && (
          <Item label={d.platformAmount}>
            <span data-testid="booking-platform-amount">
              <span className="font-semibold">
                {isolate(`${(b.platformAmount.cents / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${b.platformAmount.currency}`, locale)}
              </span>
              <span className="block text-caption text-ink-muted">{b.platformAmount.kind === "PAYOUT" ? d.payout : d.paidByGuest}
                {d.fromEmail}</span>
            </span>
          </Item>
        )}
        {b.note && (
          <Item label={owner ? d.reason : d.teamNote} wide>
            <span className="whitespace-pre-line break-words">{b.note}</span>
          </Item>
        )}
        <Item label={d.recordedOn} wide>
          {dateTimeText(new Date(b.createdAt), locale)}
          {b.cancelledAt && <span className="block text-caption text-error">{fill(d.cancelledOn, { date: dateTimeText(new Date(b.cancelledAt), locale) })}</span>}
        </Item>
      </dl>
    </div>
  );
}

function Item({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-micro font-medium text-ink-muted">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}
