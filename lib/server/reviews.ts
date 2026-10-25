import "server-only";
import { z } from "zod";
import { db } from "./db";
import { AppError } from "./errors";
import { text } from "./schemas";
import { utcToday } from "./bookings";

export const reviewInputSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  body: text(2000).pipe(z.string().min(10, "Votre commentaire est trop court.")),
});

/**
 * Guests review a listing after a completed confirmed stay, once per stay. Updates the listing's
 * denormalised rating in the same transaction. These are the site's reviews (source SITE), the only public ones; the
 * guide's (lib/server/guide/review.ts) and the platforms' typed by the team (lib/server/admin/reviews.ts, Lot 9b) are not.
 */
export async function createReview(
  orgId: string,
  authorId: string,
  listingId: string,
  input: z.infer<typeof reviewInputSchema>,
  today = utcToday(),
) {
  return db.$transaction(async (tx) => {
    const listing = await tx.listing.count({ where: { id: listingId, organizationId: orgId } });
    if (!listing) throw new AppError(404, "NOT_FOUND", "Logement introuvable.");
    const [stays, reviews] = await Promise.all([
      tx.booking.count({ where: { organizationId: orgId, listingId, guestId: authorId, status: "CONFIRMED", checkOut: { lte: today } } }),
      tx.review.count({ where: { organizationId: orgId, listingId, authorId, source: "SITE" } }),
    ]);
    if (stays === 0) throw new AppError(403, "NO_STAY", "Seuls les voyageurs ayant séjourné ici peuvent laisser un commentaire.");
    if (reviews >= stays) throw new AppError(409, "ALREADY_REVIEWED", "Vous avez déjà commenté chacun de vos séjours ici.");

    const review = await tx.review.create({
      data: { organizationId: orgId, listingId, authorId, source: "SITE", rating: input.rating, body: input.body },
      select: { id: true, rating: true, body: true, createdAt: true },
    });
    // The public rating counts the site's reviews only (guide and platform reviews are internal: Lot 9b).
    const agg = await tx.review.aggregate({ where: { organizationId: orgId, listingId, source: "SITE" }, _avg: { rating: true }, _count: true });
    await tx.listing.update({
      where: { id: listingId },
      data: { reviewCount: agg._count, ratingAvg: agg._avg.rating === null ? null : Math.round(agg._avg.rating * 100) / 100 },
    });
    return review;
  });
}
