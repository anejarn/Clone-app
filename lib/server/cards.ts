import type { Prisma } from "@/lib/generated/prisma/client";
import { formatDateRange, formatPrice } from "@/lib/format";
import { MIN_REVIEWS_FOR_RATING, PROPERTY_TYPE_LABEL } from "@/lib/labels";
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
  priceCents: true,
  cleaningFeeCents: true,
  ratingAvg: true,
  reviewCount: true,
  isGuestFavorite: true,
  place: { select: { name: true, slug: true } },
  photos: { select: { url: true }, orderBy: { position: "asc" }, take: 5 },
} satisfies Prisma.ListingSelect;

export type CardRow = Prisma.ListingGetPayload<{ select: typeof cardSelect }>;

/** Shown on listings Sigma flags as a pick (`isGuestFavorite`). */
export const FEATURED_BADGE = "Sélection Sigma";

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
  opts: { checkin?: Date; checkout?: Date; pinned?: boolean; rules?: readonly PricingRule[]; guests?: Partial<GuestCounts> } = {},
): CardData {
  const hasRating = l.reviewCount >= MIN_REVIEWS_FOR_RATING && l.ratingAvg !== null;
  const common = {
    id: l.id,
    photos: l.photos.map((p) => p.url),
    rating: hasRating ? l.ratingAvg : null,
    isNew: !hasRating,
    badge: l.isGuestFavorite ? FEATURED_BADGE : undefined,
    pinned: opts.pinned,
  };
  if (l.category === "EXPERIENCE") {
    return {
      ...common,
      href: searchHref(l.place.slug, { pinned: l.id }),
      title: l.title,
      subtitle: l.place.name,
      price: `Dès ${formatPrice(l.priceCents)}`,
      priceSuffix: "par personne",
    };
  }
  const { checkin, checkout } = opts;
  const nights = checkin && checkout ? nightsBetween(checkin, checkout) : 0;
  const type = l.propertyType ? PROPERTY_TYPE_LABEL[l.propertyType] : "Logement";
  return {
    ...common,
    // The detail page opens on the search's dates and party (its calendar and breakdown).
    href: listingHref(l.id, { checkin: checkin && toISODate(checkin), checkout: checkout && toISODate(checkout), ...opts.guests }),
    title: `${type} · ${l.place.name}`,
    subtitle: checkin && checkout ? formatDateRange(checkin, checkout) : undefined,
    // Without dates the base price of a night; with dates the stay's total, each night at its season's price.
    price: formatPrice(nights ? priceStay({ ...l, minNights: 1 }, opts.rules ?? [], checkin!, checkout!).totalCents : l.priceCents),
    priceSuffix: nights ? `pour ${nights} nuit${nights > 1 ? "s" : ""}` : "la nuit",
  };
}
