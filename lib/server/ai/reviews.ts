import "server-only";
import { parseReviewReply, reviewReplyMessages } from "@/lib/ai/prompts";
import { replyLanguage } from "@/lib/reviews/ai-draft";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { homeSecrets, mergeSecrets } from "./known";
import { askAi } from "./run";

const stripPlaceholders = (s: string) => s.replace(/\s*\[\s*(?:NOM|ADRESSE|CODE|WIFI|TEL|EMAIL|DOC|LIEN|NUMERO)[ _-]?\d{1,4}\s*\]/gi, "").replace(/[ \t]{2,}/g, " ");

/**
 * Lot 9 / Lot 13c: a draft reply to a review, in the review's language. Sent: rating, text (redacted: the reviewer's
 * and the guest's names, the home's address and codes…), the home's name, the language. The draft is returned to the
 * form; nothing is saved until the associé saves the reply (review.replied in the audit trail, the request in ai_usage).
 */
export async function draftReviewReply(actor: Authorized, reviewId: string): Promise<{ reply: string; locale: string }> {
  const { organizationId } = actor;
  const r = await db.review.findFirst({
    where: { id: reviewId, organizationId },
    select: { id: true, rating: true, body: true, locale: true, reviewerName: true, listingId: true, listing: { select: { title: true } }, author: { select: { name: true, email: true } }, booking: { select: { guestName: true, guestEmail: true, guestPhone: true } }, organization: { select: { name: true } } },
  });
  if (!r) throw new AppError(404, "NOT_FOUND", "Avis introuvable.");
  const locale = replyLanguage(r.locale, r.body);
  const known = mergeSecrets(
    { names: [r.reviewerName, r.author?.name, r.booking?.guestName], emails: [r.author?.email, r.booking?.guestEmail], phones: [r.booking?.guestPhone] },
    await homeSecrets(organizationId, r.listingId),
  );
  const { value } = await askAi({
    organizationId,
    actorId: actor.user.id,
    kind: "REVIEW_REPLY",
    target: { type: "review", id: r.id },
    known,
    build: (red) => ({ maxTokens: 600, temperature: 0.6, messages: reviewReplyMessages({ rating: r.rating, body: red.redact(r.body), locale, listingTitle: r.listing.title, brand: r.organization.name }) }),
    // The guest's first name comes back in the greeting; a public reply never gets a phone or an address back.
    parse: (answer, red) => parseReviewReply(stripPlaceholders(red.restore(answer, ["NOM"]))),
  });
  return { reply: value, locale };
}
