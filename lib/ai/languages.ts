/** The languages the AI writes listing texts in (Lot 13): V1's, then the Asian platforms' clientèle (Agoda, Trip.com). */
export const AI_LANGUAGES = ["fr", "en", "es", "ar", "zh", "ko", "ja"] as const;
export type AiLanguage = (typeof AI_LANGUAGES)[number];

export const AI_LANGUAGE_LABEL: Record<AiLanguage, string> = { fr: "Français", en: "Anglais", es: "Espagnol", ar: "Arabe", zh: "Chinois simplifié", ko: "Coréen", ja: "Japonais" };

/** The language's name in English, for the prompts. */
export const AI_LANGUAGE_PROMPT: Record<string, string> = {
  fr: "French",
  en: "English",
  es: "Spanish",
  ar: "Modern Standard Arabic",
  zh: "Simplified Chinese",
  ko: "Korean",
  ja: "Japanese",
  de: "German",
  it: "Italian",
  nl: "Dutch",
};

export function isAiLanguage(v: unknown): v is AiLanguage {
  return typeof v === "string" && (AI_LANGUAGES as readonly string[]).includes(v);
}
