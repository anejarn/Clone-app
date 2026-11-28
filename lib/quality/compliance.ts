/**
 * A home's compliance certificate (Lot 11), pure: four checks, each OK, WARNING (soon to expire / partly done) or
 * MISSING, and the home is « conforme » only when all four are OK.
 * - licence: the loi 80-14 authorisation has a number and is valid on `today` (WARNING within LICENSE_WARNING_DAYS);
 * - declarations: every past stay of the window (departure within DECLARATION_WINDOW_DAYS before today, arrival before
 *   today) has its travellers declared to the DGSN (each fiche declared; purged stays count as declared when every
 *   fiche was declared before the purge);
 * - taxes: the taxe de séjour of every stay that left before the current month is « clôturée » (paid to the commune);
 * - insurance: an insurance document of the home (or of the owner, for all their homes) valid on `today`.
 */

export const LICENSE_WARNING_DAYS = 60;
export const INSURANCE_WARNING_DAYS = 30;
export const DECLARATION_WINDOW_DAYS = 90;

export type CheckStatus = "OK" | "WARNING" | "MISSING";
export type CheckKey = "license" | "declarations" | "taxes" | "insurance";

export interface ComplianceInput {
  /** yyyy-MM-dd. */
  today: string;
  license: { number: string | null; expiresOn: string | null };
  /** The window's past stays: travellers recorded and declared. */
  stays: readonly { travelers: number; declared: number }[];
  /** Stays that left before the current month with a taxe de séjour: closed or not. */
  taxes: readonly { closed: boolean; amountCents: number }[];
  /** Insurance documents of the home or of its owner: their end of validity (null = no end typed). */
  insurances: readonly { validUntil: string | null }[];
}

export interface ComplianceCheck {
  key: CheckKey;
  status: CheckStatus;
  /** French, for the PDF and the pages. */
  detail: string;
}

export interface ComplianceResult {
  compliant: boolean;
  checks: ComplianceCheck[];
}

const fr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export function evaluateCompliance(input: ComplianceInput): ComplianceResult {
  const checks: ComplianceCheck[] = [];
  const { today } = input;

  const l = input.license;
  if (!l.number) checks.push({ key: "license", status: "MISSING", detail: "Autorisation 80-14 : demande en cours (aucun numéro)." });
  else if (!l.expiresOn) checks.push({ key: "license", status: "WARNING", detail: `Autorisation 80-14 n° ${l.number} : date d'expiration non renseignée.` });
  else if (l.expiresOn < today) checks.push({ key: "license", status: "MISSING", detail: `Autorisation 80-14 n° ${l.number} expirée le ${fr(l.expiresOn)}.` });
  else if (daysBetween(today, l.expiresOn) <= LICENSE_WARNING_DAYS) checks.push({ key: "license", status: "WARNING", detail: `Autorisation 80-14 n° ${l.number} valable jusqu'au ${fr(l.expiresOn)} : à renouveler.` });
  else checks.push({ key: "license", status: "OK", detail: `Autorisation 80-14 n° ${l.number} valable jusqu'au ${fr(l.expiresOn)}.` });

  const undeclared = input.stays.filter((s) => s.travelers === 0 || s.declared < s.travelers).length;
  if (!input.stays.length) checks.push({ key: "declarations", status: "OK", detail: `Déclarations voyageurs : aucun séjour terminé sur les ${DECLARATION_WINDOW_DAYS} derniers jours.` });
  else if (undeclared === 0) checks.push({ key: "declarations", status: "OK", detail: `Déclarations voyageurs à jour : ${input.stays.length} séjour(s) déclaré(s) sur les ${DECLARATION_WINDOW_DAYS} derniers jours.` });
  else checks.push({ key: "declarations", status: "MISSING", detail: `Déclarations voyageurs : ${undeclared} séjour(s) sur ${input.stays.length} non déclaré(s) entièrement.` });

  const open = input.taxes.filter((t) => !t.closed && t.amountCents > 0).length;
  if (open === 0) checks.push({ key: "taxes", status: "OK", detail: "Taxe de séjour reversée pour tous les séjours des mois passés." });
  else checks.push({ key: "taxes", status: "MISSING", detail: `Taxe de séjour : ${open} séjour(s) des mois passés non clôturé(s) (non reversée).` });

  const valid = input.insurances.filter((i) => i.validUntil === null || i.validUntil >= today);
  const best = valid.some((i) => i.validUntil === null) ? null : valid.map((i) => i.validUntil!).sort().at(-1);
  if (!valid.length) checks.push({ key: "insurance", status: "MISSING", detail: input.insurances.length ? "Assurance expirée : déposez l'attestation en cours." : "Assurance : aucune attestation dans le coffre-fort." });
  else if (best === null) checks.push({ key: "insurance", status: "WARNING", detail: "Assurance : attestation sans date de fin de validité." });
  else if (daysBetween(today, best!) <= INSURANCE_WARNING_DAYS) checks.push({ key: "insurance", status: "WARNING", detail: `Assurance valable jusqu'au ${fr(best!)} : à renouveler.` });
  else checks.push({ key: "insurance", status: "OK", detail: `Assurance valable jusqu'au ${fr(best!)}.` });

  return { compliant: checks.every((c) => c.status === "OK"), checks };
}

export const CHECK_LABEL: Record<CheckKey, string> = {
  license: "Autorisation 80-14",
  declarations: "Déclarations voyageurs (DGSN)",
  taxes: "Taxe de séjour reversée",
  insurance: "Assurance",
};
