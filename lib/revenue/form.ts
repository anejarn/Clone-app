import { dirhamsToCentimes, percentToBps } from "@/lib/money";
import { DEFAULT_REVENUE_PARAMS, PARAM_BOUNDS, type RevenueParams } from "./rules";

/** Form fields of Gestion des revenus (Lot 12), pure: typed text to integers. */

const SIGN_RE = /^\s*([+\-−])?\s*(.*)$/;

/** "−15" / "-15" / "+10" / "10" → basis points (−1 500, 1 000, 1 000); null when not a percentage. */
export function signedPercentToBps(input: string): number | null {
  const m = SIGN_RE.exec(input);
  if (!m || !m[2]) return null;
  const v = percentToBps(m[2]);
  if (v === null) return null;
  return m[1] === "-" || m[1] === "−" ? -v : v;
}

/** "-300" → −30 000 centimes; null when not an amount. */
export function signedDirhamsToCentimes(input: string): number | null {
  const m = SIGN_RE.exec(input);
  if (!m || !m[2]) return null;
  const v = dirhamsToCentimes(m[2]);
  if (v === null) return null;
  return m[1] === "-" || m[1] === "−" ? -v : v;
}

/** −1 500 → "-15", 1 000 → "10" (a form field's value). */
export function bpsToSignedPercent(bps: number): string {
  const abs = Math.abs(bps);
  const whole = Math.floor(abs / 100);
  const rest = abs % 100;
  const s = rest === 0 ? String(whole) : `${whole},${String(rest).padStart(2, "0").replace(/0$/, "")}`;
  return `${bps < 0 ? "-" : ""}${s}`;
}

const PERCENT_FIELDS = ["highOccupancyBps", "highOccupancyAdjBps", "lowOccupancyBps", "lowOccupancyAdjBps", "lastMinuteAdjBps", "farFutureAdjBps", "gapAdjBps"] as const;
const INT_FIELDS = ["horizonDays", "occupancyWindowDays", "occupancyHorizonDays", "lastMinuteDays", "farFutureDays", "gapMaxNights"] as const;

/** The parameters typed in the form (percentages in %, days as integers); the names of the invalid fields otherwise. */
export function parseParamsForm(get: (name: string) => string): { ok: true; params: RevenueParams } | { ok: false; fields: string[] } {
  const p: RevenueParams = { ...DEFAULT_REVENUE_PARAMS };
  const bad: string[] = [];
  for (const k of PERCENT_FIELDS) {
    const v = signedPercentToBps(get(k));
    const [min, max] = PARAM_BOUNDS[k];
    if (v === null || v < min || v > max) bad.push(k);
    else p[k] = v;
  }
  for (const k of INT_FIELDS) {
    const s = get(k).trim();
    const [min, max] = PARAM_BOUNDS[k];
    if (!/^\d+$/.test(s) || Number(s) < min || Number(s) > max) bad.push(k);
    else p[k] = Number(s);
  }
  const scope = get("occupancyScope");
  if (scope === "HOME" || scope === "ORGANIZATION") p.occupancyScope = scope;
  else bad.push("occupancyScope");
  p.gapMinStay = get("gapMinStay") === "on";
  return bad.length ? { ok: false, fields: bad } : { ok: true, params: p };
}
