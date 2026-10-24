/**
 * Translation of guests' messages and of the team's replies (Lot 8), behind one interface. No provider is chosen: a
 * machine-translation or AI provider receives the guests' words (names, places, sometimes health or family details), so
 * the choice and its loi 09-08 transfer question are the associés'. The default translates nothing (null): the inbox
 * then offers a « Traduction » field the team fills by hand, stored encrypted with the message. To plug a provider in:
 * write a MessageTranslator and pass it to setMessageTranslator() at start-up. No external call is made here.
 *
 * detectLanguage(): a small, local guess (French, Spanish, English, by common words) to label a received message;
 * null when unsure.
 */

export interface MessageTranslator {
  readonly name: string;
  /** The translation, or null when this translator can't (no provider, unsupported language, error). */
  translate(text: string, to: string, from?: string | null): Promise<string | null>;
}

export class NoopMessageTranslator implements MessageTranslator {
  readonly name = "none";
  async translate(): Promise<string | null> {
    return null;
  }
}

let current: MessageTranslator = new NoopMessageTranslator();

export function messageTranslator(): MessageTranslator {
  return current;
}

export function setMessageTranslator(t: MessageTranslator | undefined) {
  current = t ?? new NoopMessageTranslator();
}

/** Languages the team can pick for a translation (the guest languages of V1 and Arabic for the team). */
export const TRANSLATION_LANGUAGES = ["fr", "es", "en", "ar", "de", "it", "nl"] as const;
export type TranslationLanguage = (typeof TRANSLATION_LANGUAGES)[number];
export const LANGUAGE_LABEL: Record<TranslationLanguage, string> = { fr: "Français", es: "Espagnol", en: "Anglais", ar: "Arabe", de: "Allemand", it: "Italien", nl: "Néerlandais" };

export function isTranslationLanguage(v: unknown): v is TranslationLanguage {
  return typeof v === "string" && (TRANSLATION_LANGUAGES as readonly string[]).includes(v);
}

const WORDS: Record<"fr" | "es" | "en", readonly string[]> = {
  fr: ["le", "la", "les", "des", "est", "et", "nous", "vous", "je", "pour", "pas", "avec", "une", "bonjour", "merci", "est-ce", "où", "à", "notre", "arrivée", "demain", "pouvons-nous", "pouvez-vous", "arriver", "vers", "avez", "sommes", "y"],
  es: ["el", "los", "las", "es", "y", "nosotros", "usted", "yo", "para", "con", "una", "hola", "gracias", "dónde", "donde", "llegada", "mañana", "que", "por", "muy", "podemos"],
  en: ["the", "is", "and", "we", "you", "i", "for", "not", "with", "a", "hello", "hi", "thanks", "thank", "where", "arrival", "tomorrow", "our", "can", "please", "to"],
};

export function detectLanguage(text: string): "fr" | "es" | "en" | null {
  const tokens = text.toLowerCase().match(/[\p{L}'-]+/gu) ?? [];
  if (tokens.length < 3) return null;
  const score = { fr: 0, es: 0, en: 0 };
  for (const t of tokens.slice(0, 400)) for (const l of ["fr", "es", "en"] as const) if (WORDS[l].includes(t)) score[l] += 1;
  const ranked = (Object.entries(score) as ["fr" | "es" | "en", number][]).sort((a, b) => b[1] - a[1]);
  const [best, second] = ranked;
  if (best[1] < 2 || best[1] < second[1] * 1.5) return null;
  return best[0];
}
