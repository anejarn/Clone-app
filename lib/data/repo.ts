import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import type { GuestLocale } from "@/lib/i18n/locales";
import { homeSections, type HomeCategory } from "@/lib/server/catalog";
import { publicServices } from "@/lib/server/concierge/public";
import { publicOrgId } from "@/lib/server/org";

export type { CardData } from "@/lib/server/cards";
export type { HomeCategory, HomeSection } from "@/lib/server/catalog";

/** Cache tags: "listings" for catalogue edits and reviews, "availability" for bookings and cancellations. */
export const TAGS = { listings: "listings", availability: "availability", services: "services" } as const;

/**
 * The public organization's homepage rows in one language (cached per category and language: the rows' titles, the
 * cards' texts and prices are formatted for it). Its id is resolved inside the cached scope.
 */
export async function getHomeSections(category: HomeCategory, locale: GuestLocale) {
  "use cache";
  cacheLife("hours");
  cacheTag(TAGS.listings, TAGS.availability);
  return homeSections(await publicOrgId(), category, Date.now(), locale);
}

/** The concierge catalogue of the public site in one language (sale prices only), cached like the home page's rows. */
export async function getPublicServices(locale: GuestLocale) {
  "use cache";
  cacheLife("hours");
  cacheTag(TAGS.services);
  return publicServices(await publicOrgId(), locale);
}
