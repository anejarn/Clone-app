/**
 * Redaction before anything goes to the AI provider (Lot 13, loi 09-08: send the minimum). Every text a feature sends
 * goes through a Redactor, which replaces with placeholders:
 * - the values the feature knows are sensitive (KnownSecrets: the guest's names, the home's exact address, access
 *   codes, Wi-Fi passwords, document numbers, phones, e-mails), wherever they appear, whatever the case;
 * - and what looks like one: e-mail addresses, phone numbers (and any long number: cards, bank accounts), links (a
 *   guide link carries its secret), identity documents (passport MRZ, « passeport / CIN / DNI … » followed by a number,
 *   Moroccan CIN, Spanish DNI / NIE, French passport), a code after « code / digicode / cadenas / boîte à clés / PIN … »,
 *   a password after « mot de passe / password / contraseña / Wi-Fi … », a street address (« 12 rue … », « Derb … »).
 * Placeholders look like [NOM_1], [TEL_2]; the same value always gets the same placeholder. restore() puts the values
 * back in the provider's answer (a translation keeps the guest's phone number), so nothing is lost for the team.
 * Pure: no server import, unit-tested (tests/unit/ai-redact.test.ts).
 */

export type PlaceholderKind = "NOM" | "ADRESSE" | "CODE" | "WIFI" | "TEL" | "EMAIL" | "DOC" | "LIEN" | "NUMERO";

export interface KnownSecrets {
  /** People's names (guest, owner, reviewer): the full name and each part of 3 letters or more are replaced. */
  names?: (string | null | undefined)[];
  addresses?: (string | null | undefined)[];
  codes?: (string | null | undefined)[];
  wifiPasswords?: (string | null | undefined)[];
  documents?: (string | null | undefined)[];
  phones?: (string | null | undefined)[];
  emails?: (string | null | undefined)[];
}

const PLACEHOLDER_RE = /\[\s*(NOM|ADRESSE|CODE|WIFI|TEL|EMAIL|DOC|LIEN|NUMERO)[ _-]?(\d{1,4})\s*\]/gi;
const L = "\\p{L}\\p{N}";
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A literal value, not inside a word, case-insensitive; inner spaces match any run of spaces. */
const literal = (v: string) => new RegExp(`(?<![${L}])${escape(v).replace(/\s+/g, "\\s+")}(?![${L}])`, "giu");

const EMAIL_RE = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu;
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"«»]+/giu;
/** Passport machine-readable lines. */
const MRZ_RE = /\b[A-Z0-9<]{8,44}<<[A-Z0-9<]{2,44}\b/g;
const DOC_KEYWORD_RE =
  /((?<![\p{L}])(?:passeport|passport|pasaporte|passaporto|reisepass|paspoort|cin|cnie|carte d['’]identité|carte nationale|identity card|id card|national id|dni|nie|documento|n°\s*de\s*pièce|pièce d['’]identité|ausweis)(?![\p{L}])[^\n\d]{0,20}?)([A-Z]{0,3}[\s-]?\d[\dA-Z-]{3,18})/giu;
/** Moroccan CIN (1–2 letters, 5–7 digits), French passport (2 digits, 2 letters, 5 digits), Spanish DNI / NIE. */
const DOC_SHAPES_RE = /(?<![\p{L}\p{N}])(?:[A-Z]{1,2}\d{5,7}|\d{2}[A-Z]{2}\d{5}|\d{8}[A-Z]|[XYZ]\d{7}[A-Z])(?![\p{L}\p{N}])/gu;
const CODE_RE =
  /((?<![\p{L}])(?:codes?|digicode|cadenas|boîte à clés?|boite a cles?|boîte à clefs|key ?box|lock ?box|pin|code d['’]accès|access code|door code|código|clave|combinaison|combination|serrure|lock)(?![\p{L}])[^\n\d]{0,25}?)([A-Za-z#*]{0,4}\d[\dA-Za-z#*]{2,11})(?![\p{L}\p{N}])/giu;
/** A password after a separator (« mot de passe : … », « Wi-Fi password is … »). */
const PASSWORD_SEP_RE =
  /((?<![\p{L}])(?:mot de passe|mdp|password|passwd|contraseña|clave|kennwort|passwort|wachtwoord|wi-?fi(?:\s+(?:password|key|code|pass))?|clé\s+wi-?fi|code\s+wi-?fi)(?:\s+(?:du|de la|of the|del)\s+wi-?fi)?\s*(?:[:=]|\s(?:est|is|es|ist|lautet|c['’]est)(?=\s))\s*["'«“]?\s*)([^\s"'»”,;]{4,64}?)(?=["'»”]|[.,;!?]?(?:\s|$))/giu;
/** A password right after the word (« password Rose2024 »). */
const PASSWORD_BARE_RE = /((?<![\p{L}])(?:mot de passe|mdp|password|passwd|contraseña|passwort|wachtwoord)\s+)([^\s"'»”,;]{4,64}?)(?=[.,;!?]?(?:\s|$))/giu;
/** What a password looks like when only a pattern finds it: a digit, a symbol or mixed case (not « lent », « faux »). */
const looksLikePassword = (s: string) => /\d|[^\p{L}]/u.test(s) || /\p{Ll}.*\p{Lu}|\p{Lu}.*\p{Lu}/u.test(s.slice(1));
/** « 12 rue … », « 3, avenue … », « Rue … n° 5 », « Calle … 14 »: a number and a street. */
const ADDRESS_RE =
  /(?<![\p{L}\p{N}])(?:\d{1,4}\s*(?:bis|ter)?\s*,?\s*(?:rue|avenue|av\.|bd|boulevard|place|impasse|allée|chemin|route|calle|avenida|street|st\.|road|lane)\s+[^\n,.;()\d]{2,50}|(?:rue|avenue|boulevard|impasse|calle|avenida|street)\s+[\p{L}'’ -]{2,40}?,?\s*(?:n°|no\.?|nº|numéro|num\.?|#)?\s*\d{1,4}(?:\s*(?:bis|ter))?(?![\p{L}\p{N}]))/giu;
/** A medina lane and its name: « Derb Sidi Bouloukate », « Zenka Lalla … » (capitalised words). */
const LANE_RE = /(?<![\p{L}])(?:[Dd]erb|[Zz]enka|[Zz]anqat)\s+(?:\p{Lu}[\p{L}'’-]*(?:\s+(?=\p{Lu})|(?=[^\p{L}])|$)){1,4}/gu;
const DATE_LIKE = /^\d{1,2}[.\-]\d{1,2}[.\-]\d{2,4}$/;
/** Phones and any long number (cards, bank accounts): 8 digits or more, with spaces, dots, dashes or brackets. */
const NUMBER_RE = /(?<![\p{L}\p{N}])(?:\+|00)?\(?\d(?:[\s.\-]?\(?\d\)?){7,30}(?![\p{N}])/gu;

export class Redactor {
  private readonly byValue = new Map<string, string>();
  private readonly byPlaceholder = new Map<string, string>();
  private readonly counters = new Map<PlaceholderKind, number>();
  private readonly known: { kind: PlaceholderKind; value: string }[] = [];

  constructor(known: KnownSecrets = {}) {
    const add = (kind: PlaceholderKind, v: string | null | undefined, min = 3) => {
      const s = v?.trim();
      if (s && s.length >= min) this.known.push({ kind, value: s });
    };
    for (const n of known.names ?? []) {
      add("NOM", n, 2);
      for (const part of n?.split(/[\s,]+/) ?? []) if (part.replace(/[^\p{L}]/gu, "").length >= 3) add("NOM", part);
    }
    for (const a of known.addresses ?? []) add("ADRESSE", a);
    for (const c of known.codes ?? []) add("CODE", c, 2);
    for (const w of known.wifiPasswords ?? []) add("WIFI", w, 2);
    for (const d of known.documents ?? []) add("DOC", d);
    for (const p of known.phones ?? []) {
      add("TEL", p, 6);
      const digits = p?.replace(/\D/g, "");
      // The same number written another way: digits only, or the national form (06… for +2126…).
      if (digits && digits.length >= 8) {
        add("TEL", digits);
        if (digits.startsWith("212")) add("TEL", `0${digits.slice(3)}`);
      }
    }
    for (const e of known.emails ?? []) add("EMAIL", e);
    // Longest first, so that « Jean Dupont » goes before « Jean ».
    this.known.sort((a, b) => b.value.length - a.value.length);
  }

  /** How many distinct values were replaced (journaled, never the values). */
  get count(): number {
    return this.byPlaceholder.size;
  }

  private placeholder(kind: PlaceholderKind, value: string): string {
    const key = `${kind}\u0000${value.toLocaleLowerCase()}`;
    const existing = this.byValue.get(key);
    if (existing) return existing;
    const n = (this.counters.get(kind) ?? 0) + 1;
    this.counters.set(kind, n);
    const p = `[${kind}_${n}]`;
    this.byValue.set(key, p);
    this.byPlaceholder.set(p, value);
    return p;
  }

  /** The text with every sensitive value replaced. Placeholders already there are kept as they are (idempotent). */
  redact(text: string): string {
    if (!text) return text;
    // Only the parts between existing placeholders are worked on.
    const parts = text.split(/(\[(?:NOM|ADRESSE|CODE|WIFI|TEL|EMAIL|DOC|LIEN|NUMERO)_\d{1,4}\])/g);
    return parts.map((p, i) => (i % 2 === 1 ? p : this.redactSegment(p))).join("");
  }

  private redactSegment(input: string): string {
    // Each step works on the text left by the previous one; the placeholders it adds hold no digit run or keyword
    // the next patterns could take.
    const protect = (s: string, re: RegExp, fn: (m: string, ...g: string[]) => string) =>
      s
        .split(/(\[(?:NOM|ADRESSE|CODE|WIFI|TEL|EMAIL|DOC|LIEN|NUMERO)_\d{1,4}\])/g)
        .map((p, i) => (i % 2 === 1 ? p : p.replace(re, fn as (m: string, ...a: unknown[]) => string)))
        .join("");
    let s = input;
    for (const k of this.known) s = protect(s, literal(k.value), (m) => this.placeholder(k.kind, m));
    s = protect(s, URL_RE, (m) => {
      const trail = m.match(/[.,;:!?)]+$/)?.[0] ?? "";
      return this.placeholder("LIEN", m.slice(0, m.length - trail.length)) + trail;
    });
    s = protect(s, EMAIL_RE, (m) => this.placeholder("EMAIL", m));
    s = protect(s, MRZ_RE, (m) => this.placeholder("DOC", m));
    s = protect(s, DOC_KEYWORD_RE, (_m, pre, num) => pre + (num.match(/^\s*/)?.[0] ?? "") + this.placeholder("DOC", num.trim()));
    s = protect(s, PASSWORD_SEP_RE, (m, pre, pw) => (looksLikePassword(pw) ? pre + this.placeholder("WIFI", pw) : m));
    s = protect(s, PASSWORD_BARE_RE, (m, pre, pw) => (looksLikePassword(pw) ? pre + this.placeholder("WIFI", pw) : m));
    s = protect(s, CODE_RE, (_m, pre, code) => pre + this.placeholder("CODE", code));
    s = protect(s, DOC_SHAPES_RE, (m) => this.placeholder("DOC", m));
    s = protect(s, ADDRESS_RE, (m) => {
      const trimmed = m.replace(/\s+$/, "");
      return this.placeholder("ADRESSE", trimmed) + m.slice(trimmed.length);
    });
    s = protect(s, LANE_RE, (m) => {
      const trimmed = m.replace(/\s+$/, "");
      return this.placeholder("ADRESSE", trimmed) + m.slice(trimmed.length);
    });
    s = protect(s, NUMBER_RE, (m) => {
      if (DATE_LIKE.test(m.trim())) return m;
      const digits = m.replace(/\D/g, "").length;
      const phoneLike = /^(?:\+|00|0[5-8]|\(?\+)/.test(m) && digits <= 15;
      return this.placeholder(phoneLike || digits <= 12 ? "TEL" : "NUMERO", m.trim());
    });
    return s;
  }

  /** The provider's answer with the values put back (placeholders the model mangled a little too: « [ tel 2 ] »); `only`: just those kinds. */
  restore(text: string, only?: readonly PlaceholderKind[]): string {
    return text.replace(PLACEHOLDER_RE, (m, kind: string, n: string) => {
      const k = kind.toUpperCase() as PlaceholderKind;
      if (only && !only.includes(k)) return m;
      return this.byPlaceholder.get(`[${k}_${Number(n)}]`) ?? m;
    });
  }

  /** Placeholders left in a text (an answer that invented one is shown as it is, never with a guessed value). */
  static placeholdersIn(text: string): string[] {
    return [...text.matchAll(PLACEHOLDER_RE)].map((m) => m[0]);
  }

  /** True when one of the known values is still in the text (a last check on the outgoing payload). */
  leaks(text: string): boolean {
    return this.known.some((k) => literal(k.value).test(text));
  }
}

/** The instruction every prompt carries about placeholders. */
export const PLACEHOLDER_INSTRUCTION =
  "Some values were replaced by placeholders in square brackets such as [NOM_1], [TEL_1], [ADRESSE_1], [CODE_1], [LIEN_1]. Copy every placeholder exactly as it is, never translate, change, explain or invent one.";
