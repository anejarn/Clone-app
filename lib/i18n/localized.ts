import { fallbackChain, GUEST_LOCALES, isGuestLocale, type GuestLocale } from "./locales";

/**
 * Text typed by the team in several languages (a home's title and description, guide instructions,
 * recommendations…), stored as a JSON object { fr: "…", es: "…", en: "…", it: "…", nl: "…", de: "…", ar: "…" }.
 * French is the reference; a missing language falls back to English, then to French, then to any language present
 * (fallbackChain, lib/i18n/locales.ts). Pure.
 */

export type Localized = Partial<Record<GuestLocale, string>>;

/** Keeps the supported languages with non-blank text; anything else stored is ignored. */
export function readLocalized(value: unknown): Localized {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Localized = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (isGuestLocale(k) && typeof v === "string" && v.trim()) out[k] = v;
  }
  return out;
}

/** The text in `locale`, else English, else French, else the first language present; null when there is none. */
export function pickLocalized(value: unknown, locale: GuestLocale): { text: string; locale: GuestLocale } | null {
  const l = readLocalized(value);
  const order: GuestLocale[] = [...fallbackChain(locale), ...GUEST_LOCALES];
  for (const c of order) {
    const text = l[c];
    if (text) return { text, locale: c };
  }
  return null;
}

/** The languages that have their own text (for the back-office: « traduit en … »). */
export function localizedLanguages(value: unknown): GuestLocale[] {
  const l = readLocalized(value);
  return GUEST_LOCALES.filter((c) => !!l[c]);
}

/**
 * A text whose French is a column of its own (a home's title, description, house rules) and whose other languages are
 * a JSON object next to it: the text in `locale`, else English, else the French column.
 */
export function pickTranslated(french: string, translations: unknown, locale: GuestLocale): { text: string; locale: GuestLocale } {
  if (locale === "fr") return { text: french, locale: "fr" };
  const l = readLocalized(translations);
  for (const c of fallbackChain(locale)) {
    if (c === "fr") break;
    const text = l[c];
    if (text) return { text, locale: c };
  }
  return { text: french, locale: "fr" };
}
