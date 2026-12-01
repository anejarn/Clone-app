import { z } from "zod";
import { validDelays } from "./reminders";

/**
 * The parameters of a copropriété (V2-5). None encodes a legal rule: each default is a placeholder to be validated by a
 * lawyer (loi 18-00 modifiée par 106-12 et 30-24; docs/SYNDIC.md lists them), editable per copropriété (Syndic →
 * Paramètres), with the mention LEGAL_NOTICE shown next to them in the interface.
 */

export const LEGAL_NOTICE = "Valeur par défaut à faire valider par un juriste.";

export const CALLS_PER_YEAR = [1, 2, 3, 4, 6, 12] as const;

/** The defaults of a new copropriété (columns of coproprietes). */
export const SYNDIC_DEFAULTS = {
  callsPerYear: 4,
  worksFundBps: 500,
  paymentDueDays: 30,
  reminderDelaysDays: [15, 45, 90],
  autoReminders: false,
  quorumBps: 5000,
  noticeDays: 15,
  absoluteThresholdBps: 5000,
  qualifiedThresholdBps: 6667,
  doubleThresholdBps: 6667,
  doubleHeadcountBps: 5000,
  debtorNamesToCouncil: true,
  debtorNamesToAll: false,
  maxProxiesPerHolder: 3,
} as const;

/** The parameters that stand for a legal rule (shown with LEGAL_NOTICE). */
export const LEGAL_PARAMETERS = ["worksFundBps", "reminderDelaysDays", "quorumBps", "noticeDays", "absoluteThresholdBps", "qualifiedThresholdBps", "doubleThresholdBps", "doubleHeadcountBps", "paymentDueDays", "maxProxiesPerHolder"] as const;

/** "5" or "5,5" (percent) → basis points; null when invalid or outside [min, max] %. */
export function percentToBps(v: unknown, min = 0, max = 100): number | null {
  if (typeof v !== "string") return null;
  const s = v.trim().replace(",", ".").replace(/\s*%$/, "");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return null;
  const bps = Math.round(Number(s) * 100);
  return bps >= min * 100 && bps <= max * 100 ? bps : null;
}

/** "1 234,50" or "1234.5" (MAD) → centimes; null when invalid. Negative refused unless allowNegative. */
export function madToCents(v: unknown, opts: { allowNegative?: boolean; allowZero?: boolean } = {}): number | null {
  if (typeof v !== "string") return null;
  const s = v.trim().replace(/[\s  ]/g, "").replace(/MAD$/i, "").replace(",", ".");
  if (!/^-?\d{1,10}(\.\d{1,2})?$/.test(s)) return null;
  const [whole, dec = ""] = s.replace("-", "").split(".");
  const cents = Number(whole) * 100 + Number(dec.padEnd(2, "0"));
  const signed = s.startsWith("-") ? -cents : cents;
  if (signed < 0 && !opts.allowNegative) return null;
  if (signed === 0 && !opts.allowZero) return null;
  return Number.isSafeInteger(signed) ? signed : null;
}

/** "15, 45, 90" → [15, 45, 90] when valid (1–5 increasing whole days). */
export function parseDelays(v: unknown): number[] | null {
  if (typeof v !== "string") return null;
  const parts = v.split(/[,;\s]+/).filter(Boolean);
  if (!parts.every((p) => /^\d{1,4}$/.test(p))) return null;
  const n = parts.map(Number);
  return validDelays(n) ? n : null;
}

const bpsField = z.number().int().min(1).max(10_000);

export const settingsSchema = z.object({
  callsPerYear: z.number().int().refine((n) => (CALLS_PER_YEAR as readonly number[]).includes(n)),
  worksFundBps: z.number().int().min(0).max(10_000),
  paymentDueDays: z.number().int().min(0).max(365),
  reminderDelaysDays: z.array(z.number().int()).refine(validDelays),
  autoReminders: z.boolean(),
  quorumBps: z.number().int().min(0).max(10_000),
  noticeDays: z.number().int().min(0).max(365),
  absoluteThresholdBps: bpsField,
  qualifiedThresholdBps: bpsField,
  doubleThresholdBps: bpsField,
  doubleHeadcountBps: bpsField,
  debtorNamesToCouncil: z.boolean(),
  debtorNamesToAll: z.boolean(),
  maxProxiesPerHolder: z.number().int().min(1).max(1000),
});
export type SyndicSettings = z.infer<typeof settingsSchema>;

/**
 * The period label of a provisional call: « T1 2027 » (quarters), « S2 2027 » (half-years), « 03/2027 » (months),
 * « 2027 » (once a year), « P2 2027 » otherwise (every four or two months: periods numbered).
 */
export function periodLabel(year: number, callsPerYear: number, index: number): string {
  if (callsPerYear === 1) return String(year);
  if (callsPerYear === 4) return `T${index} ${year}`;
  if (callsPerYear === 2) return `S${index} ${year}`;
  if (callsPerYear === 12) return `${String(index).padStart(2, "0")}/${year}`;
  return `P${index} ${year}`;
}

/** First day (yyyy-MM-dd) of period `index` of `year` cut in callsPerYear equal runs of months. */
export function periodStart(year: number, callsPerYear: number, index: number): string {
  const month = 1 + ((index - 1) * 12) / callsPerYear;
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

/** yyyy-MM-dd + n days. */
export function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}
