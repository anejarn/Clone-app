import type { GuestLocale } from "@/lib/i18n/locales";
import { siteMessages, type SiteMessages } from "@/lib/i18n/site";
import { placeName } from "@/lib/i18n/site/places";
import { NEIGHBOURHOODS } from "@/lib/neighbourhoods";
import type { InspirationTab, Service } from "@/lib/types";

/**
 * Editorial content: changes with releases, not with bookings, so it lives in code rather than the database. The
 * texts are in the message catalogs (lib/i18n/site, `pages.services` and `pages.inspiration`), one per language.
 */

const SERVICES: [keyof SiteMessages["pages"]["services"], string][] = [
  ["voitures", "🚗"],
  ["transferts", "✈️"],
  ["excursions", "🏜️"],
  ["chef", "👩‍🍳"],
  ["hammam", "🧖"],
  ["menage", "🧹"],
  ["courses", "🛒"],
  ["photographe", "📷"],
];

/** The concierge services, as tiles on the home page. Labels only: none can be ordered online yet. */
export function services(locale: GuestLocale): Service[] {
  const labels = siteMessages(locale).pages.services;
  return SERVICES.map(([slug, emoji]) => ({ slug, label: labels[slug], emoji }));
}

/** The inspiration links under the home page: each neighbourhood with the same search, so every link leads to real results. */
export function inspiration(locale: GuestLocale): InspirationTab[] {
  const t = siteMessages(locale).pages.inspiration;
  const places = NEIGHBOURHOODS.map(({ slug, name }) => ({ slug, name: placeName({ slug, name }, locale) }));
  const byPlace = (kind: string, query = ""): InspirationTab["links"] => places.map(({ slug, name }) => ({ place: name, slug, kind, query }));
  return [
    {
      label: t.byNeighbourhood,
      links: places.flatMap(({ slug, name }) => [
        { place: name, slug, kind: t.forTwo, query: "adults=2" },
        { place: name, slug, kind: t.forFourPlus, query: "adults=4" },
      ]),
    },
    { label: t.groups, links: byPlace(t.sixPlus, "adults=6") },
    { label: t.withPet, links: byPlace(t.petsWelcome, "adults=1&pets=1") },
    { label: t.allHomes, links: byPlace(t.homesOfNeighbourhood) },
  ];
}
