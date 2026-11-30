import { guestDateRange, guestDay, plural, type Plural } from "@/lib/i18n/format";
import type { GuestLocale } from "@/lib/i18n/locales";
import { totalGuests, type GuestCounts } from "@/lib/search/params";
import { asUTC, hasNights, type DateRange } from "@/lib/search/useSearchDraft";

/**
 * "24–26 nov." for a range; "24 nov." for a check-in alone, in the page's language. react-day-picker reports the
 * first click as a range whose `to` is the same day as `from`, so a same-day end also counts as no end yet.
 */
export function datesLabel(range: DateRange | undefined, locale: GuestLocale = "fr"): string | undefined {
  if (!range?.from) return undefined;
  if (!hasNights(range)) return guestDay(asUTC(range.from), locale);
  return guestDateRange(asUTC(range.from), asUTC(range.to), locale);
}

export interface CountTexts {
  guests: Plural;
  infants: Plural;
  pets: Plural;
}

/**
 * « 2 voyageurs, 1 bébé », "2 guests, 1 infant"…: a party in the page's language (the catalogs' `ui.counts`); empty
 * when nobody is selected. The French text is lib/search/params.ts guestsSummary's.
 */
export function guestsText(g: Pick<GuestCounts, "adults" | "children" | "infants" | "pets">, counts: CountTexts, locale: GuestLocale): string {
  const parts: string[] = [];
  const guests = totalGuests(g);
  if (guests) parts.push(plural(counts.guests, guests, locale));
  if (g.infants) parts.push(plural(counts.infants, g.infants, locale));
  if (g.pets) parts.push(plural(counts.pets, g.pets, locale));
  return parts.join(locale === "ar" ? "، " : ", ");
}

export function guestsLabel(g: GuestCounts, counts: CountTexts, locale: GuestLocale): string | undefined {
  return guestsText(g, counts, locale) || undefined;
}
