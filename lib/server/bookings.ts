import { matchLocale, type GuestLocale } from "@/lib/i18n/locales";
import "server-only";
import { z } from "zod";
import { Prisma } from "@/lib/generated/prisma/client";
import { todayInTimeZone } from "@/lib/dates";
import { MAX_STAY_NIGHTS } from "@/lib/listing/stay";
import { syncBookingTasks } from "@/lib/operations/sync";
import { nightsBetween, priceStay, type PriceBreakdown } from "@/lib/pricing";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { fromISODate, isoDate, toISODate } from "@/lib/search/params";
import { availableAround, PUBLISHED } from "./catalog";
import { db } from "./db";
import { AppError } from "./errors";
import { recordAudit } from "./audit";
import { pricingRules } from "./pricing";
import { evaluatePromo, promoError } from "./promo";
import { idSchema } from "./schemas";

export const MAX_NIGHTS = MAX_STAY_NIGHTS;
/** How far ahead stays can start. */
export const BOOKING_WINDOW_DAYS = 365;
const DAY = 86_400_000;

export const stayInputSchema = z.object({
  checkIn: isoDate,
  checkOut: isoDate,
  adults: z.coerce.number().int().min(1).max(16),
  children: z.coerce.number().int().min(0).max(15).default(0),
  infants: z.coerce.number().int().min(0).max(5).default(0),
  pets: z.coerce.number().int().min(0).max(5).default(0),
});
/**
 * `locale`: the language of the page the guest booked from (a guest locale code; anything else is ignored). It
 * becomes the booking's guest language: the welcome guide and the stay's messages are written in it.
 */
export const bookingInputSchema = stayInputSchema.extend({
  listingId: idSchema,
  locale: z
    .string()
    .max(20)
    .nullish()
    .transform((v) => matchLocale(v) ?? undefined),
  /** V2-3: a promo code typed by the guest; checked and applied again here (lib/server/promo.ts). */
  promoCode: z.string().max(40).nullish(),
});

export type StayInput = z.infer<typeof stayInputSchema>;
export type BookingInput = Omit<z.infer<typeof bookingInputSchema>, "locale" | "promoCode"> & { locale?: GuestLocale; promoCode?: string | null };

export function utcToday(now = Date.now()): Date {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** "Ce logement se réserve pour 3 nuits minimum." (1 nuit, 2 nuits…). */
export function minNightsMessage(minNights: number): string {
  return `Ce logement se réserve pour ${minNights} nuit${minNights > 1 ? "s" : ""} minimum.`;
}

export interface Quote extends PriceBreakdown {
  listingId: string;
  checkIn: string;
  checkOut: string;
  /** The average price of the stay's nights, rounded to the centime (each night's is in `nightPrices`). */
  nightlyCents: number;
  /** Each night (yyyy-MM-dd) at its price: the base price, or a season's or an event's. Σ = stayCents. */
  nightPrices: { date: string; priceCents: number }[];
  /** The minimum stay that applied: the listing's, raised by a season or an event covering one of the nights. */
  minNights: number;
  available: boolean;
}

/**
 * Validates a stay against the listing's rules and prices it with the pricing engine (lib/pricing/engine.ts: base
 * price, seasons and events of the organization, minimum stay). Throws AppError for anything that can't be
 * booked at all; `available` says whether the dates are free right now. "Today" is the listing's local
 * date unless `today` is given.
 */
export async function quoteStay(
  orgId: string,
  listingId: string,
  input: StayInput,
  today?: Date,
  tx: Prisma.TransactionClient = db,
): Promise<Quote> {
  const checkIn = fromISODate(input.checkIn);
  const checkOut = fromISODate(input.checkOut);
  const nights = nightsBetween(checkIn, checkOut);
  if (checkOut <= checkIn) throw new AppError(422, "INVALID_DATES", "Le départ doit être après l'arrivée.");
  if (nights > MAX_NIGHTS) throw new AppError(422, "INVALID_DATES", `Un séjour dure ${MAX_NIGHTS} nuits au maximum.`);

  const listing = await tx.listing.findFirst({
    where: { id: listingId, organizationId: orgId, ...PUBLISHED },
    select: {
      id: true,
      category: true,
      maxGuests: true,
      priceCents: true,
      cleaningFeeCents: true,
      minNights: true,
      preparationDays: true,
      minNoticeDays: true,
      place: { select: { timezone: true } },
      amenities: { where: { amenityId: "animaux" }, select: { amenityId: true } },
    },
  });
  if (!listing) throw new AppError(404, "NOT_FOUND", "Logement introuvable.");
  const localToday = today ?? todayInTimeZone(listing.place.timezone);
  if (checkIn < localToday) throw new AppError(422, "INVALID_DATES", "L'arrivée ne peut pas être dans le passé.");
  if (checkIn.getTime() > localToday.getTime() + BOOKING_WINDOW_DAYS * DAY) {
    throw new AppError(422, "INVALID_DATES", "Les réservations ouvrent un an à l'avance.");
  }
  if (listing.category !== "HOME") throw new AppError(422, "NOT_BOOKABLE", "Seuls les logements se réservent à la nuit.");
  // Minimum notice (lot 7): no arrival before today + minNoticeDays (1 = no same-day booking).
  if (checkIn.getTime() < localToday.getTime() + listing.minNoticeDays * DAY) {
    throw new AppError(422, "MIN_NOTICE", `Ce logement se réserve au moins ${listing.minNoticeDays} jour${listing.minNoticeDays > 1 ? "s" : ""} à l'avance.`);
  }
  const rules = await pricingRules(orgId, { from: checkIn, to: checkOut, listingId }, tx);
  const price = priceStay(listing, rules, checkIn, checkOut);
  if (nights < price.minNights) {
    throw new AppError(422, "MIN_NIGHTS", minNightsMessage(price.minNights));
  }
  if (input.adults + input.children > listing.maxGuests) {
    throw new AppError(422, "TOO_MANY_GUESTS", `Ce logement accueille ${listing.maxGuests} voyageurs au maximum.`);
  }
  if (input.pets > 0 && listing.amenities.length === 0) {
    throw new AppError(422, "PETS_NOT_ALLOWED", "Les animaux ne sont pas acceptés dans ce logement.");
  }

  // Free on the nights and on the home's preparation days before and after (lot 7).
  const free = await tx.listing.count({ where: { id: listingId, organizationId: orgId, ...availableAround(checkIn, checkOut, listing.preparationDays) } });
  return {
    listingId,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    nightlyCents: price.averageNightlyCents,
    nightPrices: price.nightly.map((n) => ({ date: n.date, priceCents: n.priceCents })),
    minNights: price.minNights,
    available: free === 1,
    nights: price.nights,
    stayCents: price.stayCents,
    cleaningFeeCents: price.cleaningFeeCents,
    serviceFeeCents: price.serviceFeeCents,
    totalCents: price.totalCents,
  };
}

/** What a guest sees of their own booking: no guest contact fields (guestName/Email/Phone stay internal). */
const bookingSelect = {
  id: true,
  source: true,
  checkIn: true,
  checkOut: true,
  adults: true,
  children: true,
  infants: true,
  pets: true,
  nightlyCents: true,
  cleaningFeeCents: true,
  serviceFeeCents: true,
  discountCents: true,
  totalCents: true,
  status: true,
  createdAt: true,
  listing: {
    select: {
      id: true,
      title: true,
      propertyType: true,
      place: { select: { name: true, slug: true } },
      photos: { select: { url: true }, orderBy: { position: "asc" }, take: 1 },
    },
  },
} satisfies Prisma.BookingSelect;

export type BookingView = Prisma.BookingGetPayload<{ select: typeof bookingSelect }>;

/** Postgres exclusion-constraint violation: another confirmed stay overlaps (lost a race with the pre-check).
 * Also a deadlock (40P01) between inserts racing for the same nights: two pending inserts that each see the other in
 * the exclusion index wait for each other, and Postgres aborts one; the other goes on and takes the dates (or loses
 * them to a third), so the aborted one lost the race too.
 */
function isOverlapViolation(e: unknown): boolean {
  const text = e instanceof Error ? `${e.message} ${JSON.stringify((e as { meta?: unknown }).meta ?? "")}` : "";
  return text.includes("bookings_no_overlap") || text.includes("23P01") || text.includes("40P01");
}

/**
 * V2-1: the price a guest already paid for (a booking that needs its payment to be confirmed is created from its
 * payment's snapshot): kept as it was when they paid, whatever the price rules became meanwhile; the promo code is
 * honoured as granted then.
 */
export interface PricedSnapshot {
  nightlyCents: number;
  cleaningFeeCents: number;
  serviceFeeCents: number;
  totalCents: number;
  promo: { id: string; code: string; discountCents: number } | null;
}

/** Books a stay on a listing of `orgId` for a guest account: a DIRECT booking of that organization. */
export async function createBooking(orgId: string, guestId: string, input: BookingInput, today?: Date): Promise<BookingView> {
  try {
    return await db.$transaction((tx) => bookStayInTx(tx, orgId, guestId, input, { today }));
  } catch (e) {
    if (isOverlapViolation(e)) throw new AppError(409, "UNAVAILABLE", "Ces dates ne sont plus disponibles.");
    throw e;
  }
}

/** createBooking's work inside the caller's transaction (V2-1: the payment's finalization); `snapshot`: the paid price. */
export async function bookStayInTx(tx: Prisma.TransactionClient, orgId: string, guestId: string, input: BookingInput, opts: { today?: Date; snapshot?: PricedSnapshot } = {}): Promise<BookingView> {
  const { today, snapshot } = opts;
  const owned = await tx.listing.findFirst({ where: { id: input.listingId, organizationId: orgId }, select: { ownerId: true } });
  // Owners block their own dates with an owner block (source OWNER, entered by the team), not as guests.
  if (owned?.ownerId === guestId) throw new AppError(403, "OWN_LISTING", "Vous ne pouvez pas réserver votre propre logement.");
  const q = await quoteStay(orgId, input.listingId, input, today, tx);
  if (!q.available) throw new AppError(409, "UNAVAILABLE", "Ces dates ne sont plus disponibles.");
  // V2-3: a promo code, checked again (its row locked: its last use can't be taken twice) and taken off the nights.
  let promo: { id: string; code: string; discountCents: number } | null = snapshot ? snapshot.promo : null;
  if (!snapshot && input.promoCode?.trim()) {
    const day = toISODate(today ?? todayInTimeZone(MARRAKECH_TIMEZONE));
    const e = await evaluatePromo(tx, orgId, input.promoCode, { listingId: input.listingId, nights: q.nights, stayCents: q.stayCents, guestId, today: day }, { lock: true });
    if (!e.ok) throw promoError(e.reason);
    promo = { id: e.promoCodeId, code: e.code, discountCents: e.discountCents };
  }
  const totalCents = snapshot ? snapshot.totalCents : q.totalCents - (promo?.discountCents ?? 0);
  if (totalCents <= 0) throw new AppError(422, "PROMO_FREE_STAY", "Ce code promo ne peut pas s'appliquer à ce séjour.");
  // The stay's language: the one of the booking request, else the one the account last chose on the site; an account
  // that had none takes the request's.
  const account = await tx.user.findUnique({ where: { id: guestId }, select: { guestLocale: true } });
  const stayLocale = input.locale ?? account?.guestLocale ?? null;
  if (input.locale && account && !account.guestLocale) await tx.user.update({ where: { id: guestId }, data: { guestLocale: input.locale } });
  const booking = await tx.booking.create({
    data: {
      organizationId: orgId,
      listingId: input.listingId,
      source: "DIRECT",
      guestId,
      ...(stayLocale && { guestLocale: stayLocale }),
      checkIn: fromISODate(input.checkIn),
      checkOut: fromISODate(input.checkOut),
      adults: input.adults,
      children: input.children,
      infants: input.infants,
      pets: input.pets,
      // The average of the nights; totalCents is the exact sum (schema: Booking.nightlyCents).
      nightlyCents: snapshot?.nightlyCents ?? q.nightlyCents,
      cleaningFeeCents: snapshot?.cleaningFeeCents ?? q.cleaningFeeCents,
      serviceFeeCents: snapshot?.serviceFeeCents ?? q.serviceFeeCents,
      ...(promo && { discountCents: promo.discountCents }),
      totalCents,
    },
    select: bookingSelect,
  });
  if (promo) {
    await tx.promoRedemption.create({ data: { organizationId: orgId, promoCodeId: promo.id, bookingId: booking.id, guestId, discountCents: promo.discountCents } });
    await recordAudit(tx, { organizationId: orgId, actorId: guestId, action: "promo.redeemed", targetType: "booking", targetId: booking.id, details: { promoCodeId: promo.id, code: promo.code, discountCents: promo.discountCents } });
  }
  // The team's field tasks for the stay (linen, welcome, cleaning): lib/operations/sync.ts.
  await syncBookingTasks(tx, booking.id, { today });
  return booking;
}

export { isOverlapViolation };

/**
 * The guest's stays in this organization only: rows whose guestId is this account. Platform bookings and owner
 * blocks have no account (guestId NULL), so they never show up in anyone's trips.
 */
export async function listBookings(orgId: string, guestId: string): Promise<BookingView[]> {
  return db.booking.findMany({ where: { organizationId: orgId, guestId }, select: bookingSelect, orderBy: { checkIn: "desc" } });
}

/**
 * Guests can cancel their own confirmed direct stays until the day before arrival (listing's local date). A platform
 * booking is cancelled on its platform (the change then reaches Sigma by iCal or e-mail, lot 7).
 */
export async function cancelBooking(orgId: string, guestId: string, bookingId: string, today?: Date): Promise<BookingView> {
  const booking = await db.booking.findFirst({
    where: { id: bookingId, organizationId: orgId },
    select: { guestId: true, source: true, status: true, checkIn: true, listing: { select: { place: { select: { timezone: true } } } } },
  });
  // Someone else's booking, or another organization's, reads as missing, so ids can't be probed.
  if (!booking || booking.guestId !== guestId) throw new AppError(404, "NOT_FOUND", "Réservation introuvable.");
  if (booking.status !== "CONFIRMED") throw new AppError(409, "NOT_CANCELLABLE", "Cette réservation est déjà annulée.");
  if (booking.source !== "DIRECT") {
    throw new AppError(409, "NOT_CANCELLABLE", "Cette réservation a été faite sur une plateforme : annulez-la sur cette plateforme.");
  }
  if (booking.checkIn <= (today ?? todayInTimeZone(booking.listing.place.timezone))) {
    throw new AppError(409, "NOT_CANCELLABLE", "Le séjour a déjà commencé.");
  }
  return db.$transaction(async (tx) => {
    const cancelled = await tx.booking.update({
      where: { id: bookingId, organizationId: orgId, source: "DIRECT", status: "CONFIRMED" },
      data: { status: "CANCELLED", cancelledAt: new Date() },
      select: bookingSelect,
    });
    // Its field tasks not started yet are cancelled.
    await syncBookingTasks(tx, cancelled.id, { today });
    return cancelled;
  });
}
