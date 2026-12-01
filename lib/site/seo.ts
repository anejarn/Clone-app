import { GUEST_LOCALES, LOCALE_INFO } from "@/lib/i18n/locales";
import { localizeHref } from "@/lib/i18n/paths";

/**
 * Search engines (V2-3), pure: the sitemap's entries (every public page in every language, each with its hreflang
 * alternates and x-default) and the structured data of a listing page (schema.org JSON-LD). Own wording and data only.
 */

export interface SitemapEntry {
  url: string;
  lastModified?: Date;
  alternates: { languages: Record<string, string> };
}

/** One entry per language of each unprefixed public path, each listing all the languages and x-default. */
export function sitemapEntries(origin: string, pages: readonly { path: string; lastModified?: Date }[]): SitemapEntry[] {
  const o = origin.replace(/\/+$/, "");
  return pages.flatMap(({ path, lastModified }) => {
    const languages: Record<string, string> = {};
    for (const l of GUEST_LOCALES) languages[LOCALE_INFO[l].hreflang] = o + localizeHref(path, l);
    languages["x-default"] = o + path;
    return GUEST_LOCALES.map((l) => ({ url: o + localizeHref(path, l), ...(lastModified && { lastModified }), alternates: { languages } }));
  });
}

export interface ListingJsonLdInput {
  url: string;
  name: string;
  description: string;
  images: readonly string[];
  /** The neighbourhood (never the street address). */
  neighbourhood: string;
  city: string;
  country: string;
  /** Approximate position, as the public map shows it. */
  lat: number;
  lng: number;
  maxGuests: number;
  bedrooms: number;
  bathrooms: number;
  amenities: readonly string[];
  /** The base nightly price, centimes of MAD. */
  priceCents: number;
  rating: { value: number; count: number } | null;
  brand: string;
  locale: string;
}

/** schema.org VacationRental-style data: a LodgingBusiness offering an Accommodation, in the page's language. */
export function listingJsonLd(x: ListingJsonLdInput): Record<string, unknown> {
  const round = (n: number) => Math.round(n * 1_000) / 1_000;
  return {
    "@context": "https://schema.org",
    "@type": "LodgingBusiness",
    "@id": `${x.url}#lodging`,
    name: x.name,
    description: x.description,
    url: x.url,
    inLanguage: x.locale,
    image: x.images.slice(0, 8),
    brand: { "@type": "Brand", name: x.brand },
    address: { "@type": "PostalAddress", addressLocality: x.city, addressRegion: x.neighbourhood, addressCountry: x.country },
    geo: { "@type": "GeoCoordinates", latitude: round(x.lat), longitude: round(x.lng) },
    priceRange: `${Math.round(x.priceCents / 100)} MAD`,
    currenciesAccepted: "MAD",
    ...(x.rating && { aggregateRating: { "@type": "AggregateRating", ratingValue: Math.round(x.rating.value * 100) / 100, reviewCount: x.rating.count, bestRating: 5, worstRating: 1 } }),
    containsPlace: {
      "@type": "Accommodation",
      name: x.name,
      occupancy: { "@type": "QuantitativeValue", maxValue: x.maxGuests },
      numberOfBedrooms: x.bedrooms,
      numberOfBathroomsTotal: x.bathrooms,
      amenityFeature: x.amenities.map((name) => ({ "@type": "LocationFeatureSpecification", name, value: true })),
    },
    makesOffer: {
      "@type": "Offer",
      priceSpecification: { "@type": "UnitPriceSpecification", price: (x.priceCents / 100).toFixed(2), priceCurrency: "MAD", unitText: "NIGHT" },
    },
  };
}

/** A JSON-LD object as the text of a <script type="application/ld+json">: no closing tag can break out of it. */
export function jsonLdText(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}
