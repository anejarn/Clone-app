import { reviewReplyMessages } from "@/lib/ai/prompts";
import { detectLanguage } from "@/lib/translation";

/**
 * AI-drafted reply to a review (Lot 9, « brouillon de réponse aux avis proposé par l'IA, validé par l'équipe »; Lot 13).
 * The server side is lib/server/ai/reviews.ts: it sends the rating, the text (redacted), the home's name and the
 * language only — never the guest's contact or identity; the draft fills the reply field, and the associé edits and
 * saves it themselves (the AI proposes, a person validates). Off unless the provider is configured and the feature on.
 */

/** The language of the reply: the review's, else a guess from its text, else French. */
export function replyLanguage(locale: string | null, body: string): string {
  return locale ?? detectLanguage(body) ?? "fr";
}

export { reviewReplyMessages };
