import type { GuestFlagCategory } from "../generated/prisma/enums";
import { parseIsoDay } from "../concierge/request";
import { CONTROL_RE } from "../server/schemas";

/**
 * The internal list of guests with a problem (Lot 9c), pure: categories, the entry form and the retention setting.
 * An entry is a FACT (what happened, when, in which stay), never an opinion about a person: a short note, a category
 * from the list, the incident's date. Loi 09-08: the notice below is PROVISIONAL, to validate by Sigma's lawyer.
 */

export const GUEST_FLAG_CATEGORIES: readonly GuestFlagCategory[] = ["NON_PAYMENT", "DAMAGE", "NOISE_PARTY", "HOUSE_RULES", "BEHAVIOUR", "FRAUD", "OTHER"];

export const GUEST_FLAG_CATEGORY_LABEL: Record<GuestFlagCategory, string> = {
  NON_PAYMENT: "Impayé",
  DAMAGE: "Dégâts dans le logement",
  NOISE_PARTY: "Bruit, fête non autorisée",
  HOUSE_RULES: "Règlement intérieur non respecté",
  BEHAVIOUR: "Comportement envers l'équipe ou le voisinage",
  FRAUD: "Fraude (paiement, identité)",
  OTHER: "Autre fait",
};

export const GUEST_FLAG_LIMITS = { note: 500, minRetentionDays: 30, maxRetentionDays: 3650 } as const;
export const DEFAULT_GUEST_FLAG_RETENTION_DAYS = 730;

/** PROVISIONAL notice (loi 09-08, RGPD for European guests): to validate by Sigma's lawyer before going live. */
export const GUEST_FLAG_NOTICE =
  "Texte provisoire, à valider par l'avocat de Sigma (loi 09-08, déclaration CNDP). Cette liste sert uniquement à prévenir les incidents dans les logements gérés par l'organisation. " +
  "N'y inscrivez que des faits vérifiables et utiles (impayé, dégâts, fête non autorisée…), jamais d'opinion, d'origine, de religion, de santé ni d'autre donnée sensible. " +
  "Elle n'est visible que des associés de l'organisation, jamais des voyageurs, des propriétaires, des agents ni d'une autre organisation. " +
  "Chaque inscription est effacée automatiquement à la fin de la durée de conservation ; un voyageur peut demander l'accès à ses données, leur rectification ou leur effacement (droit à l'effacement ci-dessous).";

export interface GuestFlagInput {
  category: GuestFlagCategory;
  note: string;
  incidentDate: Date;
}

export type FieldErrors = Record<string, string>;

export function parseGuestFlagForm(values: Record<string, string>, bounds: { today: Date; earliest: Date }): { ok: true; input: GuestFlagInput } | { ok: false; fieldErrors: FieldErrors } {
  const e: FieldErrors = {};
  const category = (values.category ?? "").trim();
  if (!(GUEST_FLAG_CATEGORIES as readonly string[]).includes(category)) e.category = "Motif : choisissez dans la liste";
  const note = (values.note ?? "").replace(/\r\n?/g, "\n").trim();
  if (!note) e.note = "Note : décrivez le fait en quelques mots";
  else if (note.length > GUEST_FLAG_LIMITS.note) e.note = `Note : ${GUEST_FLAG_LIMITS.note} caractères au maximum`;
  else if (CONTROL_RE.test(note)) e.note = "Note : caractères non autorisés";
  const day = parseIsoDay((values.incidentDate ?? "").trim());
  if (!day) e.incidentDate = "Date du fait : une date";
  else if (day.getTime() > bounds.today.getTime()) e.incidentDate = "Date du fait : pas dans le futur";
  else if (day.getTime() < bounds.earliest.getTime()) e.incidentDate = "Date du fait : au plus tôt l'arrivée du séjour";
  if (values.factual !== "on") e.factual = "Confirmez que la note ne contient que des faits";
  if (Object.keys(e).length) return { ok: false, fieldErrors: e };
  return { ok: true, input: { category: category as GuestFlagCategory, note, incidentDate: day! } };
}

export function parseRetentionDays(raw: string | undefined): { ok: true; days: number } | { ok: false; error: string } {
  const t = (raw ?? "").trim();
  const n = /^\d{1,4}$/.test(t) ? Number(t) : NaN;
  if (!(n >= GUEST_FLAG_LIMITS.minRetentionDays && n <= GUEST_FLAG_LIMITS.maxRetentionDays)) {
    return { ok: false, error: `Durée : un nombre de jours entre ${GUEST_FLAG_LIMITS.minRetentionDays} et ${GUEST_FLAG_LIMITS.maxRetentionDays}` };
  }
  return { ok: true, days: n };
}

/** The last incident day still kept on `today` (entries whose incident is before it are purged). */
export function retentionCutoff(today: Date, days: number): Date {
  return new Date(today.getTime() - days * 86_400_000);
}
