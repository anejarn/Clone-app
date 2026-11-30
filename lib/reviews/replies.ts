import type { GuestLocale } from "../i18n/locales";
import { renderTemplate, type LocalizedTexts, type PlaceholderValues } from "../messaging/template";

/**
 * Reply templates for the team's answer to a review (Lot 9b), in the seven guest languages, by tone. The team picks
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
      it: "Grazie mille {prenom?} per questa bellissima recensione! Tutto il team è felice che il soggiorno a {logement} le sia piaciuto. Sarà un piacere accoglierla di nuovo a Marrakech.\n{organisation}",
      nl: "Hartelijk dank {prenom?} voor deze mooie beoordeling! Het hele team is blij dat uw verblijf in {logement} u is bevallen. Graag tot een volgende keer in Marrakech.\n{organisation}",
      de: "Vielen Dank {prenom?} für diese schöne Bewertung! Das ganze Team freut sich, dass Ihnen Ihr Aufenthalt in {logement} gefallen hat. Wir freuen uns darauf, Sie wieder in Marrakesch zu begrüßen.\n{organisation}",
      ar: "شكرًا جزيلًا {prenom?} على هذا الرأي الجميل! الفريق كله سعيد بأن إقامتكم في {logement} نالت إعجابكم. يسعدنا استقبالكم من جديد في مراكش.\n{organisation}",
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
      it: "Grazie {prenom?} per il suo riscontro su {logement}. Siamo contenti che alcuni aspetti le siano piaciuti e prendiamo nota di ciò che può essere migliorato: il team se ne sta già occupando.\n{organisation}",
      nl: "Dank u {prenom?} voor uw reactie over {logement}. Wij zijn blij dat bepaalde punten u bevielen en nemen nota van wat beter kan: het team gaat er meteen mee aan de slag.\n{organisation}",
      de: "Vielen Dank {prenom?} für Ihre Rückmeldung zu {logement}. Wir freuen uns, dass Ihnen einiges gefallen hat, und nehmen zur Kenntnis, was sich verbessern lässt: Das Team kümmert sich bereits darum.\n{organisation}",
      ar: "شكرًا {prenom?} على ملاحظاتكم حول {logement}. يسعدنا أن بعض الجوانب أعجبتكم، ونأخذ بعين الاعتبار ما يمكن تحسينه: الفريق يعمل على ذلك من الآن.\n{organisation}",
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
      it: "{prenom?}, grazie per aver trovato il tempo di scriverci, e le porgiamo le nostre scuse: il suo soggiorno a {logement} non è stato all'altezza di ciò che vogliamo offrire. Abbiamo trasmesso le sue osservazioni al team e vorremmo parlarne direttamente con lei.\n{organisation}",
      nl: "{prenom?}, dank u dat u de tijd hebt genomen om ons te schrijven, en onze oprechte excuses: uw verblijf in {logement} voldeed niet aan wat wij willen bieden. Wij hebben uw opmerkingen aan het team doorgegeven en bespreken ze graag rechtstreeks met u.\n{organisation}",
      de: "{prenom?}, vielen Dank, dass Sie sich die Zeit genommen haben, uns zu schreiben, und bitte entschuldigen Sie: Ihr Aufenthalt in {logement} entsprach nicht dem, was wir bieten möchten. Wir haben Ihre Anmerkungen an das Team weitergegeben und würden gern direkt mit Ihnen darüber sprechen.\n{organisation}",
      ar: "{prenom?}، شكرًا على الوقت الذي خصصتموه للكتابة إلينا، ونقدّم لكم اعتذارنا: إقامتكم في {logement} لم تكن في مستوى ما نريد تقديمه. لقد أحلنا ملاحظاتكم على الفريق ونودّ مناقشتها معكم مباشرة.\n{organisation}",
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
      it: "Grazie {prenom?} per la sua recensione!\n{organisation}",
      nl: "Dank u {prenom?} voor uw beoordeling!\n{organisation}",
      de: "Vielen Dank {prenom?} für Ihre Bewertung!\n{organisation}",
      ar: "شكرًا {prenom?} على رأيكم!\n{organisation}",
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
