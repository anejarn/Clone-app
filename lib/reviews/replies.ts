import type { GuestLocale } from "../i18n/locales";
import { renderTemplate, type LocalizedTexts, type PlaceholderValues } from "../messaging/template";

/**
 * Reply templates for the team's answer to a review (Lot 9b), in French, Spanish and English, by tone. The team picks
 * one, it is rendered for the review ({prenom?}, {logement}, {organisation}: lib/messaging/template.ts) in the review's
 * language, then edited by hand before saving: a reply is always written and validated by a person. The AI draft is
 * for later (lib/reviews/ai-draft.ts, no provider chosen). Sigma's own wording, to reread by the associés.
 */

export interface ReplyTemplate {
  id: "positive" | "mixed" | "negative" | "thanks";
  label: string;
  /** The ratings it suits (suggested first in the list). */
  ratings: readonly number[];
  bodies: Required<LocalizedTexts>;
}

export const REPLY_TEMPLATES: readonly ReplyTemplate[] = [
  {
    id: "positive",
    label: "Avis positif (4 ou 5 étoiles)",
    ratings: [4, 5],
    bodies: {
      fr: "Merci beaucoup {prenom?} pour ce très bel avis\u202f! Toute l'équipe est ravie que votre séjour à {logement} vous ait plu. Au plaisir de vous accueillir à nouveau à Marrakech.\n{organisation}",
      es: "¡Muchas gracias {prenom?} por esta opinión tan bonita! Todo el equipo está encantado de que haya disfrutado de su estancia en {logement}. Esperamos recibirle de nuevo en Marrakech.\n{organisation}",
      en: "Thank you so much {prenom?} for this lovely review! The whole team is delighted you enjoyed your stay at {logement}. We look forward to welcoming you back to Marrakech.\n{organisation}",
    },
  },
  {
    id: "mixed",
    label: "Avis mitigé (3 étoiles)",
    ratings: [3],
    bodies: {
      fr: "Merci {prenom?} pour votre retour sur {logement}. Nous sommes contents que certains aspects vous aient plu, et nous prenons note de ce qui peut être amélioré\u00a0: l'équipe s'en occupe dès maintenant.\n{organisation}",
      es: "Gracias {prenom?} por sus comentarios sobre {logement}. Nos alegra que algunos aspectos le hayan gustado y tomamos nota de lo que se puede mejorar: el equipo ya se está ocupando.\n{organisation}",
      en: "Thank you {prenom?} for your feedback on {logement}. We are glad you liked some aspects, and we have noted what can be improved: the team is already working on it.\n{organisation}",
    },
  },
  {
    id: "negative",
    label: "Avis négatif (1 ou 2 étoiles)",
    ratings: [1, 2],
    bodies: {
      fr: "{prenom?}, merci d'avoir pris le temps de nous écrire, et toutes nos excuses\u00a0: votre séjour à {logement} n'a pas été à la hauteur de ce que nous voulons offrir. Nous avons transmis vos remarques à l'équipe et nous aimerions en parler avec vous directement.\n{organisation}",
      es: "{prenom?}, gracias por tomarse el tiempo de escribirnos y le pedimos disculpas: su estancia en {logement} no estuvo a la altura de lo que queremos ofrecer. Hemos transmitido sus comentarios al equipo y nos gustaría hablarlo con usted directamente.\n{organisation}",
      en: "{prenom?}, thank you for taking the time to write to us, and our sincere apologies: your stay at {logement} did not live up to what we want to offer. We have passed your comments on to the team and would like to discuss them with you directly.\n{organisation}",
    },
  },
  {
    id: "thanks",
    label: "Remerciement court",
    ratings: [1, 2, 3, 4, 5],
    bodies: {
      fr: "Merci {prenom?} pour votre avis\u202f!\n{organisation}",
      es: "¡Gracias {prenom?} por su opinión!\n{organisation}",
      en: "Thank you {prenom?} for your review!\n{organisation}",
    },
  },
];

/** The templates in the order suggested for a rating (the matching tone first). */
export function templatesFor(rating: number): ReplyTemplate[] {
  return [...REPLY_TEMPLATES].sort((a, b) => Number(b.ratings.includes(rating)) - Number(a.ratings.includes(rating)));
}

/** A template rendered for a review: the text the composer is filled with. */
export function renderReply(t: ReplyTemplate, locale: GuestLocale | string | null, values: PlaceholderValues): string {
  return renderTemplate({ bodies: t.bodies }, locale, values).text;
}
