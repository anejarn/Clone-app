import "server-only";
import type { ReviewSource } from "@/lib/generated/prisma/enums";
import { Prisma } from "@/lib/generated/prisma/client";
import { firstName } from "@/lib/messaging/template";
import { localInstant } from "@/lib/operations/schedule";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import type { PlatformReviewInput } from "@/lib/reviews/form";
import { BOOKING_SOURCE_OF, TYPED_REVIEW_SOURCES } from "@/lib/reviews/labels";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";

/**
 * Reviews in the back-office (Lot 9b, Avis, associés only): every review of the organization (the site's, the guests'
 * from the guide, the platforms' typed in by the team), the team's reply written by hand from a template
 * (lib/reviews/replies.ts; the AI draft is a disabled slot, lib/reviews/ai-draft.ts), and a platform's review typed in
 * (source, home, rating, date, text, optionally its stay by the platform's reservation code). Another organization's
 * review or home is « introuvable ». Audited without any text or name.
 */

const reviewNotFound = () => new AppError(404, "NOT_FOUND", "Avis introuvable.");
export const REVIEW_LIST_LIMIT = 200;

export interface ReviewFilters {
  source?: ReviewSource;
  listingId?: string;
  /** Only reviews without a reply. */
  toAnswer?: boolean;
}

export interface ReviewView {
  id: string;
  source: ReviewSource;
  rating: number;
  body: string;
  createdAt: Date;
  locale: string | null;
  listing: { id: string; title: string };
  booking: { id: string; checkIn: Date; checkOut: Date } | null;
  /** The name shown: the site's author, the stay's guest (first name), or the platform's reviewer name. */
  authorName: string | null;
  firstName: string | null;
  reply: string | null;
  repliedAt: Date | null;
  typed: boolean;
}

const select = {
  id: true,
  source: true,
  rating: true,
  body: true,
  createdAt: true,
  locale: true,
  reviewerName: true,
  reply: true,
  repliedAt: true,
  listing: { select: { id: true, title: true } },
  author: { select: { name: true } },
  booking: { select: { id: true, checkIn: true, checkOut: true, guestName: true, guest: { select: { name: true } } } },
} satisfies Prisma.ReviewSelect;

function view(r: Prisma.ReviewGetPayload<{ select: typeof select }>): ReviewView {
  const name = r.author?.name ?? r.reviewerName ?? r.booking?.guest?.name ?? r.booking?.guestName ?? null;
  return {
    id: r.id,
    source: r.source,
    rating: r.rating,
    body: r.body,
    createdAt: r.createdAt,
    locale: r.locale,
    listing: r.listing,
    booking: r.booking && { id: r.booking.id, checkIn: r.booking.checkIn, checkOut: r.booking.checkOut },
    authorName: name,
    firstName: name ? firstName(name) || null : null,
    reply: r.reply,
    repliedAt: r.repliedAt,
    typed: (TYPED_REVIEW_SOURCES as readonly string[]).includes(r.source),
  };
}

export async function listReviews(actor: Authorized, f: ReviewFilters = {}): Promise<{ items: ReviewView[]; truncated: boolean }> {
  const rows = await db.review.findMany({
    where: { organizationId: actor.organizationId, ...(f.source && { source: f.source }), ...(f.listingId && { listingId: f.listingId }), ...(f.toAnswer && { reply: null }) },
    select,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: REVIEW_LIST_LIMIT + 1,
  });
  return { items: rows.slice(0, REVIEW_LIST_LIMIT).map(view), truncated: rows.length > REVIEW_LIST_LIMIT };
}

export async function getReview(actor: Authorized, id: string): Promise<ReviewView | null> {
  const r = await db.review.findFirst({ where: { id, organizationId: actor.organizationId }, select });
  return r && view(r);
}

/** Reviews of the guide and the platforms still without a reply (the site's are counted apart: not to answer). */
export async function reviewsToAnswer(organizationId: string): Promise<number> {
  return db.review.count({ where: { organizationId, reply: null, source: { not: "SITE" } } });
}

export async function addPlatformReview(actor: Authorized, input: PlatformReviewInput): Promise<{ id: string }> {
  const { organizationId } = actor;
  const listing = await db.listing.findFirst({ where: { id: input.listingId, organizationId, category: "HOME" }, select: { id: true } });
  if (!listing) throw new AppError(404, "NOT_FOUND", "Bien introuvable.");
  let bookingId: string | null = null;
  if (input.platformRef) {
    const source = BOOKING_SOURCE_OF[input.source];
    const b = source ? await db.booking.findFirst({ where: { organizationId, source, externalRef: input.platformRef }, select: { id: true, listingId: true } }) : null;
    if (!b) throw new AppError(422, "UNKNOWN_BOOKING", "Aucune réservation de cette plateforme avec ce code : vérifiez-le, ou laissez-le vide.");
    if (b.listingId !== listing.id) throw new AppError(422, "OTHER_LISTING", "Cette réservation concerne un autre logement.");
    bookingId = b.id;
  }
  try {
    return await db.$transaction(async (tx) => {
      const r = await tx.review.create({
        data: {
          organizationId,
          listingId: listing.id,
          bookingId,
          source: input.source,
          rating: input.rating,
          body: input.body,
          locale: input.locale,
          reviewerName: input.reviewerName,
          enteredById: actor.user.id,
          // The day the guest posted it, at noon in Marrakech: counted in that day's period on the dashboard.
          createdAt: localInstant(input.day, 12 * 60, MARRAKECH_TIMEZONE),
        },
        select: { id: true },
      });
      await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "review.entered", targetType: "review", targetId: r.id, details: { source: input.source, listingId: listing.id, bookingId, rating: input.rating } });
      return r;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new AppError(409, "DUPLICATE", "Un avis de cette plateforme est déjà saisi pour ce séjour.");
    throw e;
  }
}

export async function replyToReview(actor: Authorized, id: string, reply: string): Promise<void> {
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    const r = await tx.review.findFirst({ where: { id, organizationId }, select: { id: true, source: true, reply: true } });
    if (!r) throw reviewNotFound();
    await tx.review.update({ where: { id }, data: { reply, repliedAt: new Date(), repliedById: actor.user.id } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "review.replied", targetType: "review", targetId: id, details: { source: r.source, edited: r.reply !== null, length: reply.length } });
  });
}

/** Deletes a review typed in by the team (a mistake); the site's and the guide's are the guests' own. */
export async function deleteTypedReview(actor: Authorized, id: string): Promise<void> {
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    const r = await tx.review.findFirst({ where: { id, organizationId }, select: { id: true, source: true, listingId: true } });
    if (!r) throw reviewNotFound();
    if (!(TYPED_REVIEW_SOURCES as readonly string[]).includes(r.source)) throw new AppError(409, "NOT_TYPED", "Seuls les avis saisis à la main peuvent être supprimés.");
    await tx.review.delete({ where: { id } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "review.deleted", targetType: "review", targetId: id, details: { source: r.source, listingId: r.listingId } });
  });
}

/** What the Avis page needs besides the list: the homes (filter, typing form) and the organization's name (replies). */
export async function reviewPageContext(actor: Authorized): Promise<{ listings: { id: string; title: string }[]; organizationName: string }> {
  const [listings, org] = await Promise.all([
    db.listing.findMany({ where: { organizationId: actor.organizationId, category: "HOME" }, select: { id: true, title: true }, orderBy: [{ title: "asc" }, { id: "asc" }] }),
    db.organization.findUniqueOrThrow({ where: { id: actor.organizationId }, select: { name: true } }),
  ]);
  return { listings, organizationName: org.name };
}
