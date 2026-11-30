import "server-only";
import { todayInTimeZone } from "@/lib/dates";
import { publicCalendar, type PublicNight, type TaxVersions } from "@/lib/listing/stay";
import { addNights } from "@/lib/pricing/engine";
import { fromISODate } from "@/lib/search/params";
import { BOOKING_WINDOW_DAYS, MAX_NIGHTS } from "./bookings";
import { bookedRanges, getListing, PUBLISHED } from "./catalog";
import { db } from "./db";
import { taxVersions } from "./declarations/tax";
import { pricingRules } from "./pricing";

/** Nights the page's calendar covers: every arrival the booking window allows, plus the longest stay. */
export const CALENDAR_DAYS = BOOKING_WINDOW_DAYS + MAX_NIGHTS;

export type ListingPage = NonNullable<Awaited<ReturnType<typeof listingPage>>>;

/**
 * Everything /logements/[id] shows (V2-3, brought forward): a published home of `orgId`, else null (the page is then a
 * 404). Built on getListing's public select (no owner, address, exact coordinates, access codes, notes or terms), plus
 * the central calendar of the next CALENDAR_DAYS nights (lot 7: confirmed stays, owner blocks, preparation days,
 * minimum notice; Lots 2/3: seasons, events, minimum stays), the tourist tax rates and the organization's indicative
 * EUR rate. Nothing else of the rules leaves the server: a night carries its price and minimum, never a season's name.
 */
export async function listingPage(orgId: string, id: string, today?: string) {
  const listing = await getListing(orgId, id);
  if (!listing || listing.category !== "HOME") return null;
  const terms = await db.listing.findFirst({
    where: { id, organizationId: orgId, ...PUBLISHED },
    select: {
      preparationDays: true,
      minNoticeDays: true,
      checkInMinutes: true,
      checkOutMinutes: true,
      place: { select: { timezone: true } },
      amenities: { where: { amenityId: "animaux" }, select: { amenityId: true } },
      organization: { select: { checkInMinutes: true, checkOutMinutes: true, statementEurRateMicros: true } },
    },
  });
  if (!terms) return null;
  const localToday = today ?? todayInTimeZone(terms.place.timezone).toISOString().slice(0, 10);
  const from = fromISODate(localToday);
  const to = fromISODate(addNights(localToday, CALENDAR_DAYS));
  const p = terms.preparationDays;
  const [rules, booked, tax] = await Promise.all([
    pricingRules(orgId, { from, to, listingId: id }),
    // Stays just outside the window still take its first or last nights through their preparation days.
    bookedRanges(orgId, id, fromISODate(addNights(localToday, -p)), fromISODate(addNights(localToday, CALENDAR_DAYS + p))),
    taxVersions(db, orgId, [id]),
  ]);
  const nights: PublicNight[] = publicCalendar({
    listing: { id, priceCents: listing.priceCents, cleaningFeeCents: listing.cleaningFeeCents, minNights: listing.minNights, preparationDays: p, minNoticeDays: terms.minNoticeDays },
    rules,
    booked,
    today: localToday,
    days: CALENDAR_DAYS,
  });
  // Rates are public (they are what the guest pays); the rows' ids are not needed and stay on the server.
  const publicTax: TaxVersions = {
    org: tax.org.map((v, i) => ({ ...v, id: `o${i}` })),
    listing: tax.listing.map((v, i) => ({ ...v, id: `l${i}` })),
  };
  // The guide row holds the home's access texts: only its house-rules translations are public.
  const { amenities, guide, ...rest } = listing;
  return {
    ...rest,
    houseRulesTranslations: guide?.houseRulesTranslations ?? {},
    amenities: amenities.map((a) => a.amenity),
    petsAllowed: terms.amenities.length > 0,
    checkInMinutes: terms.checkInMinutes ?? terms.organization.checkInMinutes,
    checkOutMinutes: terms.checkOutMinutes ?? terms.organization.checkOutMinutes,
    today: localToday,
    nights,
    tax: publicTax,
    eurRateMicros: terms.organization.statementEurRateMicros,
  };
}
