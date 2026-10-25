/**
 * Slot for an AI-drafted reply to a review (Lot 9, « brouillon de réponse aux avis proposé par l'IA, validé par
 * l'équipe »). DISABLED: no AI provider is chosen yet (choice of the associés; the provider is a transfer of personal
 * data out of Morocco under loi 09-08, to handle before going live — TACHES_SIGMA.md, « Avant la mise en ligne »).
 * Nothing here calls any external service. When a provider is chosen, it implements ReviewReplyDrafter and is plugged in
 * with setReviewReplyDrafter() at start-up; the review page then offers « Proposer un brouillon » and the associé
 * still edits and saves the reply themselves (the AI proposes, a person validates). Send it the rating, the text, the
 * home's name and the language only — never the guest's contact or identity.
 */

export interface ReviewReplyDraftInput {
  rating: number;
  body: string;
  locale: string | null;
  listingTitle: string;
}

export interface ReviewReplyDrafter {
  /** The provider's name, shown to the team. */
  name: string;
  draft(input: ReviewReplyDraftInput): Promise<string>;
}

let drafter: ReviewReplyDrafter | null = null;

/** The plugged-in drafter, or null (the default: no AI provider). */
export function reviewReplyDrafter(): ReviewReplyDrafter | null {
  return drafter;
}

export function setReviewReplyDrafter(d: ReviewReplyDrafter | null | undefined): void {
  drafter = d ?? null;
}
