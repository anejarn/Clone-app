import { GUEST_LOCALES, isGuestLocale, type GuestLocale } from "@/lib/i18n/locales";

/**
 * The staff's texts of a public neighbourhood page (V2-3), pure: { <guest locale>: { intro, body } } as stored in
 * neighbourhood_pages.texts. A language without its own text shows the site's generic wording for that language
 * (lib/i18n/site `pages.neighbourhood`), never another language's text: each address stays in one language.
 */

export interface NeighbourhoodText {
  intro: string;
  body: string;
}

export type NeighbourhoodTexts = Partial<Record<GuestLocale, NeighbourhoodText>>;

export const MAX_INTRO = 400;
export const MAX_BODY = 4_000;

export function parseNeighbourhoodTexts(json: unknown): NeighbourhoodTexts {
  const out: NeighbourhoodTexts = {};
  if (!json || typeof json !== "object" || Array.isArray(json)) return out;
  for (const [k, v] of Object.entries(json as Record<string, unknown>)) {
    if (!isGuestLocale(k) || !v || typeof v !== "object") continue;
    const o = v as Record<string, unknown>;
    const intro = typeof o.intro === "string" ? o.intro.trim().slice(0, MAX_INTRO) : "";
    const body = typeof o.body === "string" ? o.body.trim().slice(0, MAX_BODY) : "";
    if (intro || body) out[k] = { intro, body };
  }
  return out;
}

/** The form's fields (intro_fr, body_fr, …) to texts; empty languages are dropped. */
export function textsFromForm(get: (name: string) => string): NeighbourhoodTexts {
  const raw: Record<string, NeighbourhoodText> = {};
  for (const l of GUEST_LOCALES) raw[l] = { intro: get(`intro_${l}`), body: get(`body_${l}`) };
  return parseNeighbourhoodTexts(raw);
}

/** The body as paragraphs (blank lines separate them). */
export function paragraphs(body: string): string[] {
  return body
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean);
}
