import "server-only";
import { formatDate } from "@/lib/format";
import { Prisma } from "@/lib/generated/prisma/client";
import type { GuestLocale } from "@/lib/i18n/locales";
import { parseGuideReviewForm, type GuideReviewError } from "@/lib/reviews/form";
import { accessState } from "@/lib/guide/window";
import { recordAudit } from "../audit";
import { db } from "../db";
import { RateLimiter } from "../rate-limit";
import { resolveGuideLink } from "./guest";

/**
 * The guest's review from the welcome guide (Lot 9b, « Demande d'avis »): after the check-out time and while the link
 * works (30 days after the stay, lib/guide/window.ts), one per stay (reviews_bookingId_source_key), a rating 1–5 and an
 * optional comment, in the guide's language. No account: the guide link is the key. Stored as a review of source GUIDE
 * (internal: shown to the team on the dashboard and in Avis, never on the public site), with the stay and its home.
 * The guest sees it afterwards, with the team's reply once there is one. Audited (actor null) with ids and the rating
 * only — never the text. Limits: 10 submissions per client address in 10 minutes, 5 per stay per hour.
 */

export const guideReviewClientLimiter = new RateLimiter(10, 10 * 60_000);
export const guideReviewStayLimiter = new RateLimiter(5, 60 * 60_000);

export interface GuestReviewView {
  /** True after the departure: the form (or the review given) is shown. */
  open: boolean;
  mine: { rating: number; body: string; date: string; reply: string | null } | null;
}

export async function guestReviewView(link: { organizationId: string; bookingId: string }, opts: { open: boolean }): Promise<GuestReviewView> {
  if (!opts.open) return { open: false, mine: null };
  const r = await db.review.findFirst({ where: { organizationId: link.organizationId, bookingId: link.bookingId, source: "GUIDE" }, select: { rating: true, body: true, createdAt: true, reply: true } });
  return { open: true, mine: r && { rating: r.rating, body: r.body, date: formatDate(new Date(`${r.createdAt.toISOString().slice(0, 10)}T00:00:00Z`)), reply: r.reply } };
}

export type GuideReviewResult =
  | { ok: true; id: string }
  | { ok: false; code: "unavailable" | "rateLimited" | "closed" | "already" }
  | { ok: false; code: "form"; errors: Partial<Record<GuideReviewError, true>> };

export async function submitGuideReview(token: unknown, values: Record<string, string>, ctx: { now?: Date; client?: string; locale: GuestLocale }): Promise<GuideReviewResult> {
  const now = ctx.now ?? new Date();
  if (ctx.client && !guideReviewClientLimiter.take(ctx.client, now.getTime())) return { ok: false, code: "rateLimited" };
  const resolved = await resolveGuideLink(token, now, ctx.client);
  if (!resolved) return { ok: false, code: "unavailable" };
  const { booking: b, link, window } = resolved;
  if (accessState(window, now) !== "AFTER") return { ok: false, code: "closed" };
  if (!guideReviewStayLimiter.take(b.id, now.getTime())) return { ok: false, code: "rateLimited" };
  const parsed = parseGuideReviewForm(values);
  if (!parsed.ok) return { ok: false, code: "form", errors: parsed.errors };
  try {
    return await db.$transaction(async (tx) => {
      const r = await tx.review.create({
        data: { organizationId: link.organizationId, listingId: b.listing.id, bookingId: b.id, source: "GUIDE", rating: parsed.input.rating, body: parsed.input.body, locale: ctx.locale },
        select: { id: true },
      });
      await recordAudit(tx, { organizationId: link.organizationId, actorId: null, action: "review.submitted", targetType: "review", targetId: r.id, details: { bookingId: b.id, listingId: b.listing.id, source: "GUIDE", rating: parsed.input.rating, via: "guide" } });
      return { ok: true as const, id: r.id };
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: false, code: "already" };
    throw e;
  }
}
