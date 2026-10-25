import { parseIsoDay } from "../concierge/request";
import { CONTROL_RE, ID_RE } from "../server/schemas";
import { TYPED_REVIEW_SOURCES, type TypedReviewSource } from "./labels";

/**
 * Review forms (Lot 9b), pure: the guest's review from the guide (rating + optional comment, errors as codes so the
 * guide shows them in the guest's language), a platform's review typed by the team, and the team's reply.
 */

export const REVIEW_LIMITS = { body: 2000, reply: 2000, reviewerName: 80, platformRef: 64 } as const;

const cleanText = (raw: string | undefined) => (raw ?? "").replace(/\r\n?/g, "\n").trim();

function rating(raw: string | undefined): number | null {
  const t = (raw ?? "").trim();
  return /^[1-5]$/.test(t) ? Number(t) : null;
}

export type GuideReviewError = "rating" | "comment";

export function parseGuideReviewForm(values: Record<string, string>): { ok: true; input: { rating: number; body: string } } | { ok: false; errors: Partial<Record<GuideReviewError, true>> } {
  const errors: Partial<Record<GuideReviewError, true>> = {};
  const r = rating(values.rating);
  if (r === null) errors.rating = true;
  const body = cleanText(values.comment);
  if (body.length > REVIEW_LIMITS.body || CONTROL_RE.test(body)) errors.comment = true;
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, input: { rating: r!, body } };
}

export interface PlatformReviewInput {
  source: TypedReviewSource;
  listingId: string;
  rating: number;
  body: string;
  /** The day the guest posted it (UTC midnight). */
  day: Date;
  reviewerName: string | null;
  /** The platform's reservation code, to link the stay (optional). */
  platformRef: string | null;
  locale: "fr" | "es" | "en" | null;
}

export type FieldErrors = Record<string, string>;

/** A platform's review typed by an associé. `today` bounds the date (no review from the future). */
export function parsePlatformReviewForm(values: Record<string, string>, today: Date): { ok: true; input: PlatformReviewInput } | { ok: false; fieldErrors: FieldErrors } {
  const e: FieldErrors = {};
  const source = (values.source ?? "").trim();
  if (!(TYPED_REVIEW_SOURCES as readonly string[]).includes(source)) e.source = "Plateforme : choisissez dans la liste";
  const listingId = (values.listingId ?? "").trim();
  if (!ID_RE.test(listingId)) e.listingId = "Logement : choisissez dans la liste";
  const r = rating(values.rating);
  if (r === null) e.rating = "Note : de 1 à 5";
  const body = cleanText(values.body);
  if (body.length > REVIEW_LIMITS.body) e.body = `Texte : ${REVIEW_LIMITS.body} caractères au maximum`;
  else if (CONTROL_RE.test(body)) e.body = "Texte : caractères non autorisés";
  const day = parseIsoDay((values.date ?? "").trim());
  if (!day) e.date = "Date : une date (JJ/MM/AAAA)";
  else if (day.getTime() > today.getTime()) e.date = "Date : pas dans le futur";
  else if (day.getTime() < today.getTime() - 3 * 366 * 86_400_000) e.date = "Date : moins de trois ans";
  const reviewerName = (values.reviewerName ?? "").trim();
  if (reviewerName.length > REVIEW_LIMITS.reviewerName || CONTROL_RE.test(reviewerName)) e.reviewerName = `Nom affiché : ${REVIEW_LIMITS.reviewerName} caractères au maximum`;
  const platformRef = (values.platformRef ?? "").trim().toUpperCase();
  if (platformRef && !/^[A-Z0-9-]{3,64}$/.test(platformRef)) e.platformRef = "Code de réservation : lettres, chiffres et tirets";
  const locale = (values.locale ?? "").trim();
  if (locale && !["fr", "es", "en"].includes(locale)) e.locale = "Langue : choisissez dans la liste";
  if (Object.keys(e).length) return { ok: false, fieldErrors: e };
  return {
    ok: true,
    input: { source: source as TypedReviewSource, listingId, rating: r!, body, day: day!, reviewerName: reviewerName || null, platformRef: platformRef || null, locale: (locale || null) as PlatformReviewInput["locale"] },
  };
}

export function parseReplyForm(values: Record<string, string>): { ok: true; reply: string } | { ok: false; error: string } {
  const reply = cleanText(values.reply);
  if (!reply) return { ok: false, error: "Réponse : écrivez un texte (ou choisissez un modèle)." };
  if (reply.length > REVIEW_LIMITS.reply) return { ok: false, error: `Réponse : ${REVIEW_LIMITS.reply} caractères au maximum.` };
  if (CONTROL_RE.test(reply)) return { ok: false, error: "Réponse : caractères non autorisés." };
  return { ok: true, reply };
}
