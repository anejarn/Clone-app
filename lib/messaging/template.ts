import { DEFAULT_GUEST_LOCALE, fallbackChain, isGuestLocale, type GuestLocale } from "../i18n/locales";

/**
 * Message templates (Lot 8), pure: placeholders, validation and rendering in the guest's language.
 *
 * Syntax: {prenom} is replaced by its value; {prenom?} too, but is optional — left empty without a value, where a
 * missing {prenom} is reported (`missing`) so the team sees it before sending. {{ and }} write a literal brace.
 * Values are inserted as plain text in one pass: a guest named « {lien_guide} » stays that text, never a link.
 * Control characters and line breaks in a value become spaces; a value is cut at 300 characters.
 *
 * Never an access code: templates may only point to the welcome guide ({lien_guide}), which shows the codes from the
 * arrival time only (lib/guide/window.ts). Placeholders naming a code or a password are refused at saving.
 *
 * Languages: a template has a French text (required) and optional ones in the other guest languages (Spanish,
 * English, Italian, Dutch, German, Arabic); a missing one falls back to English, then to French.
 */

export const PLACEHOLDERS = ["prenom", "nom", "logement", "date_arrivee", "date_depart", "heure_arrivee", "heure_depart", "nuits", "lien_guide", "lien_enregistrement", "lien_avis", "wifi", "conciergerie", "organisation"] as const;
export type Placeholder = (typeof PLACEHOLDERS)[number];

export const PLACEHOLDER_LABEL: Record<Placeholder, string> = {
  prenom: "Prénom du voyageur",
  nom: "Nom complet du voyageur",
  logement: "Nom du logement",
  date_arrivee: "Date d'arrivée (JJ/MM/AAAA)",
  date_depart: "Date de départ (JJ/MM/AAAA)",
  heure_arrivee: "Heure d'arrivée (à partir de)",
  heure_depart: "Heure de départ (avant)",
  nuits: "Nombre de nuits",
  lien_guide: "Lien du guide d'accueil (les codes y apparaissent à l'arrivée)",
  lien_enregistrement: "Lien de l'enregistrement en ligne (pièces d'identité, règlement intérieur, heure d'arrivée)",
  lien_avis: "Lien pour donner son avis depuis le guide (ouvert après le départ)",
  wifi: "Nom du réseau Wi-Fi (jamais le mot de passe)",
  conciergerie: "Téléphone de la conciergerie",
  organisation: "Nom de l'organisation",
};

export type PlaceholderValues = Partial<Record<Placeholder, string | number | null | undefined>>;

const FORBIDDEN_RE = /code|digicode|mot_?de_?passe|password|mdp|cle|cles|alarme|cadenas|pin/;

type Token = { kind: "text"; value: string } | { kind: "var"; name: string; optional: boolean };

export type ParseResult = { ok: true; tokens: Token[]; used: Placeholder[] } | { ok: false; error: string };

export function parseTemplate(text: string): ParseResult {
  const tokens: Token[] = [];
  const used = new Set<Placeholder>();
  let buf = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "{" && text[i + 1] === "{") {
      buf += "{";
      i++;
      continue;
    }
    if (c === "}" && text[i + 1] === "}") {
      buf += "}";
      i++;
      continue;
    }
    if (c === "{") {
      const end = text.indexOf("}", i);
      if (end < 0) return { ok: false, error: "Accolade « { » non fermée : écrivez {{ pour une accolade." };
      const raw = text.slice(i + 1, end).trim();
      const m = /^([a-z_]{1,40})(\?)?$/.exec(raw);
      if (!m) return { ok: false, error: `« {${raw}} » n'est pas un champ : utilisez par exemple {prenom} ou {lien_guide} (écrivez {{ pour une accolade).` };
      const name = m[1];
      if (FORBIDDEN_RE.test(name.replace(/_/g, "")) || FORBIDDEN_RE.test(name)) {
        return { ok: false, error: `« {${name}} » : les codes d'accès et mots de passe ne vont jamais dans un message. Ils passent uniquement par le lien du guide ({lien_guide}), visibles à partir de l'arrivée.` };
      }
      if (!(PLACEHOLDERS as readonly string[]).includes(name)) return { ok: false, error: `Champ inconnu « {${name}} ». Champs possibles : ${PLACEHOLDERS.map((p) => `{${p}}`).join(", ")}.` };
      if (buf) tokens.push({ kind: "text", value: buf });
      buf = "";
      tokens.push({ kind: "var", name, optional: !!m[2] });
      used.add(name as Placeholder);
      i = end;
      continue;
    }
    buf += c;
  }
  if (buf) tokens.push({ kind: "text", value: buf });
  return { ok: true, tokens, used: [...used] };
}

export function cleanValue(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return "";
  return String(v)
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 300);
}

export interface Rendered {
  text: string;
  /** Required placeholders without a value (left empty). */
  missing: Placeholder[];
}

/** Marks where a value was left empty while rendering (control characters never survive cleanValue). */
const EMPTY = "\u0000";
/** Spaces a template may put around a placeholder: plain, tab, no-break and narrow no-break (French « Sigma ! »). */
const SP = "[ \\t\\u00a0\\u202f]*";
const EMPTY_RE = new RegExp(`(${SP})${EMPTY}(?:${SP}${EMPTY})*(${SP})`, "g");
/** An empty value opening a line, followed by « , » or « ; ». */
const LINE_START_EMPTY_RE = new RegExp(`(^|\\n)${SP}${EMPTY}(?:${SP}${EMPTY})*${SP}[,;]${SP}(\\p{Ll})?`, "gu");

/**
 * Tidies the spot of a value left empty, and only it: the template's own spacing is kept everywhere else, e.g. the
 * French space (or narrow no-break space) before « ! ? ; : ».
 * - before a punctuation mark, keeps the template's spacing before the mark and drops the one before the value:
 *   « Bonjour {prenom?}, » → « Bonjour, »; « Bonjour {prenom?} ! » → « Bonjour ! »; « Hola {prenom?}: » → « Hola: »;
 * - at the start of a line, drops the spaces and a following « , » or « ; » and capitalises what comes next:
 *   « {prenom?}, merci » → « Merci »;
 * - between two words, leaves one space; at the end of a line, none.
 */
function tidyEmpty(out: string): string {
  return out
    .replace(LINE_START_EMPTY_RE, (_m, start: string, letter?: string) => `${start}${letter ? letter.toUpperCase() : ""}`)
    .replace(EMPTY_RE, (m, before: string, after: string, offset: number, all: string) => {
      const prev = all[offset - 1];
      const next = all[offset + m.length];
      if (prev === undefined || prev === "\n") return "";
      if (next === undefined || next === "\n") return "";
      if (/[,.;:!?)\]»…]/.test(next)) return after;
      return (after || before).slice(0, 1);
    });
}

/** Renders one text. A text that doesn't parse is returned as it is (templates are validated when saved). */
export function renderText(text: string, values: PlaceholderValues): Rendered {
  const parsed = parseTemplate(text.replaceAll(EMPTY, ""));
  if (!parsed.ok) return { text, missing: [] };
  const missing = new Set<Placeholder>();
  let out = "";
  for (const t of parsed.tokens) {
    if (t.kind === "text") out += t.value;
    else {
      const v = cleanValue(values[t.name as Placeholder]);
      if (!v && !t.optional) missing.add(t.name as Placeholder);
      out += v || EMPTY;
    }
  }
  return { text: (out.includes(EMPTY) ? tidyEmpty(out) : out).trim(), missing: [...missing] };
}

export type LocalizedTexts = Partial<Record<GuestLocale, string>>;

/** The text of a language, else English, else French; with the language actually used. */
export function pickLocale(texts: LocalizedTexts, locale: string | null | undefined): { locale: GuestLocale; text: string } {
  const want: GuestLocale = isGuestLocale(locale) ? locale : DEFAULT_GUEST_LOCALE;
  for (const l of fallbackChain(want)) {
    const text = texts[l]?.trim();
    if (text) return { locale: l, text };
  }
  return { locale: DEFAULT_GUEST_LOCALE, text: "" };
}

export function renderTemplate(t: { bodies: LocalizedTexts; subjects?: LocalizedTexts }, locale: string | null | undefined, values: PlaceholderValues): Rendered & { locale: GuestLocale; subject: string } {
  const body = pickLocale(t.bodies, locale);
  const r = renderText(body.text, values);
  // The subject in the body's language (else French), never a missing-value report of its own.
  const subjectText = t.subjects?.[body.locale]?.trim() || t.subjects?.fr?.trim() || "";
  return { ...r, locale: body.locale, subject: subjectText ? renderText(subjectText, values).text : "" };
}

/** Reads a stored { fr, es, en, it, nl, de, ar } JSON. */
export function readTexts(v: unknown): LocalizedTexts {
  const out: LocalizedTexts = {};
  if (v && typeof v === "object") for (const [k, s] of Object.entries(v as Record<string, unknown>)) if (isGuestLocale(k) && typeof s === "string" && s.trim()) out[k] = s;
  return out;
}

/** The first name of a guest's full name (« Lucía Fernández » → « Lucía »; « DUPONT/TEST » style already cleaned). */
export function firstName(name: string | null | undefined): string {
  return cleanValue(name).split(" ")[0] ?? "";
}
