import type { Prisma } from "@/lib/generated/prisma/client";
import { fill, guestDateRange, guestPrice, guestRating, plural } from "@/lib/i18n/format";
import { DEFAULT_GUEST_LOCALE, type GuestLocale } from "@/lib/i18n/locales";
import { pickTranslated } from "@/lib/i18n/localized";
import { siteMessages } from "@/lib/i18n/site";
import { placeName } from "@/lib/i18n/site/places";
import { MIN_REVIEWS_FOR_RATING } from "@/lib/labels";
import { nightsBetween, priceStay, type PricingRule } from "@/lib/pricing";
import { toISODate, toSearchParams, type GuestCounts } from "@/lib/search/params";

/** Everything a ListingCard renders, precomputed on the server. */
export interface CardData {
  id: string;
  href: string;
  title: string;
  /** "8–10 janv." / place name for experiences, omitted when unknown */
  subtitle?: string;
  price: string;
  priceSuffix: string;
  /** Average shown once a listing has MIN_REVIEWS_FOR_RATING reviews; before that the card says "Note à venir". */
  rating: number | null;
  /** The average in the page's language (« 4,92 », "4.92"); "" without one. */
  ratingText: string;
  /** Read before the average by screen readers (« Note moyenne : »). */
  ratingLabel: string;
  /** Shown instead of an average (« Note à venir »). */
  ratingSoon: string;
  isNew: boolean;
  badge?: string;
  photos: string[];
  pinned?: boolean;
}

export const cardSelect = {
  id: true,
  category: true,
  propertyType: true,
  title: true,
  titleTranslations: true,
  priceCents: true,
  cleaningFeeCents: true,
  ratingAvg: true,
  reviewCount: true,
  isGuestFavorite: true,
  place: { select: { name: true, slug: true } },
  photos: { select: { url: true }, orderBy: { position: "asc" }, take: 5 },
} satisfies Prisma.ListingSelect;

export type CardRow = Prisma.ListingGetPayload<{ select: typeof cardSelect }>;

/** Shown on listings the organization flags as a pick (`isGuestFavorite`): « Sélection Sigma » in French. */
export function featuredBadge(locale: GuestLocale): string {
  return siteMessages(locale).pages.card.featured;
}

export function searchHref(placeSlug: string, q: Parameters<typeof toSearchParams>[0]): string {
  const qs = toSearchParams(q).toString();
  return `/s/${placeSlug}/homes${qs ? `?${qs}` : ""}`;
}

/** The public page of a home (/logements/[id]), with the dates searched so its calendar opens on them. */
export function listingHref(id: string, q: Parameters<typeof toSearchParams>[0] = {}): string {
  const qs = toSearchParams(q).toString();
  return `/logements/${encodeURIComponent(id)}${qs ? `?${qs}` : ""}`;
}

export function toCard(
  l: CardRow,
  /** `rules`: the organization's price rules over the dates, so a stay's total is the quote's (lib/pricing/engine.ts). */
  opts: { checkin?: Date; checkout?: Date; pinned?: boolean; rules?: readonly PricingRule[]; guests?: Partial<GuestCounts>; locale?: GuestLocale } = {},
): CardData {
  const locale = opts.locale ?? DEFAULT_GUEST_LOCALE;
  const m = siteMessages(locale);
  const c = m.pages.card;
  const hasRating = l.reviewCount >= MIN_REVIEWS_FOR_RATING && l.ratingAvg !== null;
  const place = placeName(l.place, locale);
  const common = {
    id: l.id,
    photos: l.photos.map((p) => p.url),
    rating: hasRating ? l.ratingAvg : null,
    ratingText: hasRating ? guestRating(l.ratingAvg!, locale) : "",
    ratingLabel: m.ui.card.ratingLabel,
    ratingSoon: m.ui.card.ratingSoon,
    isNew: !hasRating,
    badge: l.isGuestFavorite ? c.featured : undefined,
    pinned: opts.pinned,
  };
  if (l.category === "EXPERIENCE") {
    return {
      ...common,
      href: searchHref(l.place.slug, { pinned: l.id }),
      title: pickTranslated(l.title, l.titleTranslations, locale).text,
      subtitle: place,
      price: fill(c.from, { price: guestPrice(l.priceCents, locale) }),
      priceSuffix: c.perPerson,
    };
  }
  const { checkin, checkout } = opts;
  const nights = checkin && checkout ? nightsBetween(checkin, checkout) : 0;
  const type = l.propertyType ? m.pages.propertyTypes[l.propertyType] : c.home;
  return {
    ...common,
    // The detail page opens on the search's dates and party (its calendar and breakdown).
    href: listingHref(l.id, { checkin: checkin && toISODate(checkin), checkout: checkout && toISODate(checkout), ...opts.guests }),
    title: fill(c.typeIn, { type, place }),
    subtitle: checkin && checkout ? guestDateRange(checkin, checkout, locale) : undefined,
    // Without dates the base price of a night; with dates the stay's total, each night at its season's price.
    price: guestPrice(nights ? priceStay({ ...l, minNights: 1 }, opts.rules ?? [], checkin!, checkout!).totalCents : l.priceCents, locale),
    priceSuffix: nights ? fill(c.forNights, { nights: plural(m.ui.counts.nights, nights, locale) }) : c.perNight,
  };
}
