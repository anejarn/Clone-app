import "server-only";
import type { GuestLocale } from "@/lib/i18n/locales";
import { searchHomes } from "@/lib/server/catalog";
import { parseSearchQuery } from "@/lib/search/params";

/** The first page of a neighbourhood's homes, as the search shows them without dates. */
export async function searchHome(orgId: string, slug: string, locale: GuestLocale) {
  return (await searchHomes(orgId, slug, parseSearchQuery({}), 1, locale)).cards;
}
