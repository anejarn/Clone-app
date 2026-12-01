import { marketPull, type MarketSignal } from "@/lib/market/signal";
import { MIN_NIGHTLY_CENTS, PERCENT_BPS_MAX, PERCENT_BPS_MIN, addNights, ruleCoversNight, type PriceAdjustment } from "@/lib/pricing/engine";

/**
 * Gestion des revenus (Lot 12, CLAUDE.md module 16), pure: no database, no clock. From a night's reference price (the
 * pricing engine's price from the base price and the seasons and events of Prix, without any revenue price), the
 * suggested price of that night and the reasons for it.
 *
 * Amounts are integer centimes of dirham, percentages integer basis points (10 000 = 100 %). Nights are yyyy-MM-dd.
 *
 * **Order of the adjustments** (always the same, every one listed in the reasons):
 *   1. the local event covering the night (revenue events: one per night, the one moving the price the most; events
 *      don't add up, the others are named in the reason);
 *   2. the occupancy of the window around the night (home's or organization's): high → premium, low → discount, only
 *      for nights less than occupancyHorizonDays ahead (far nights are always empty);
 *   3. the lead time: less than lastMinuteDays before the night → last-minute discount; farFutureDays or more → premium;
 *   4. an isolated gap (a free run of at most gapMaxNights nights between two booked nights) → discount, and the minimum
 *      stay of its nights lowered to the gap's length (when gapMinStay and that is shorter);
 *   5. (V2-4) the market: with enough comparable homes (lib/market/), the price so far moves toward their median by the
 *      organization's weight (lib/market/signal.ts marketPull), then is rounded to the whole dirham again.
 * Percentages are **added** (+15 % event − 10 % last minute = +5 %), the sum kept within −90 % … +500 % (the bounds of
 * Prix), then fixed amounts (an event « +300 MAD ») are added, then the price is **rounded once** to the whole dirham,
 * half up, and finally **clamped to [floor, ceiling]** of the home (the floor agreed with the owner always wins), never
 * under 1 MAD. A night without any adjustment keeps its reference price (clamped, not rounded).
 */

export type RevenueEventAdjustment = PriceAdjustment;

export interface RevenueEventInput {
  id: string;
  name: string;
  /** First and last night (included), yyyy-MM-dd. */
  startDate: string;
  endDate: string;
  /** PERCENT: on the reference price; FIXED: centimes added (negative: taken off) per night. */
  adjustment: RevenueEventAdjustment;
  toVerify: boolean;
}

export type OccupancyScope = "HOME" | "ORGANIZATION";

/** The organization's parameters (table revenue_settings; DEFAULT_REVENUE_PARAMS without a row). */
export interface RevenueParams {
  /** Nights suggested from today: today … today + horizonDays − 1. */
  horizonDays: number;
  occupancyScope: OccupancyScope;
  /** Nights of the window around a night (centered: night − ⌊w/2⌋ … night − ⌊w/2⌋ + w − 1). */
  occupancyWindowDays: number;
  /** Occupancy adjustments only for nights less than this many days ahead. */
  occupancyHorizonDays: number;
  /** Occupancy at or above → highOccupancyAdjBps. */
  highOccupancyBps: number;
  highOccupancyAdjBps: number;
  /** Occupancy at or below → lowOccupancyAdjBps. */
  lowOccupancyBps: number;
  lowOccupancyAdjBps: number;
  /** Nights less than this many days ahead (0 = tonight) get lastMinuteAdjBps. 0: never. */
  lastMinuteDays: number;
  lastMinuteAdjBps: number;
  /** Nights this many days ahead or more get farFutureAdjBps. 0: never. */
  farFutureDays: number;
  farFutureAdjBps: number;
  /** Free runs of at most this many nights between two booked nights are « nuits isolées ». 0: never. */
  gapMaxNights: number;
  gapAdjBps: number;
  /** Lower the minimum stay of an isolated gap's nights to the gap's length. */
  gapMinStay: boolean;
}

export const DEFAULT_REVENUE_PARAMS: RevenueParams = {
  horizonDays: 180,
  occupancyScope: "HOME",
  occupancyWindowDays: 14,
  occupancyHorizonDays: 60,
  highOccupancyBps: 8_000,
  highOccupancyAdjBps: 1_000,
  lowOccupancyBps: 4_000,
  lowOccupancyAdjBps: -1_000,
  lastMinuteDays: 7,
  lastMinuteAdjBps: -1_500,
  farFutureDays: 120,
  farFutureAdjBps: 1_000,
  gapMaxNights: 2,
  gapAdjBps: -1_500,
  gapMinStay: true,
};

/** Bounds the form and the database accept for each parameter. */
export const PARAM_BOUNDS: Record<Exclude<keyof RevenueParams, "occupancyScope" | "gapMinStay">, [number, number]> = {
  horizonDays: [7, 365],
  occupancyWindowDays: [3, 60],
  occupancyHorizonDays: [0, 365],
  highOccupancyBps: [0, 10_000],
  highOccupancyAdjBps: [PERCENT_BPS_MIN, PERCENT_BPS_MAX],
  lowOccupancyBps: [0, 10_000],
  lowOccupancyAdjBps: [PERCENT_BPS_MIN, PERCENT_BPS_MAX],
  lastMinuteDays: [0, 60],
  lastMinuteAdjBps: [PERCENT_BPS_MIN, PERCENT_BPS_MAX],
  farFutureDays: [0, 730],
  farFutureAdjBps: [PERCENT_BPS_MIN, PERCENT_BPS_MAX],
  gapMaxNights: [0, 7],
  gapAdjBps: [PERCENT_BPS_MIN, PERCENT_BPS_MAX],
};

/** The problems of a set of parameters (empty: valid). */
export function paramErrors(p: RevenueParams): string[] {
  const out: string[] = [];
  for (const [k, [min, max]] of Object.entries(PARAM_BOUNDS)) {
    const v = p[k as keyof typeof PARAM_BOUNDS];
    if (!Number.isInteger(v) || v < min || v > max) out.push(k);
  }
  if (p.lowOccupancyBps >= p.highOccupancyBps) out.push("lowOccupancyBps");
  if (p.farFutureDays !== 0 && p.farFutureDays <= p.lastMinuteDays) out.push("farFutureDays");
  if (p.occupancyScope !== "HOME" && p.occupancyScope !== "ORGANIZATION") out.push("occupancyScope");
  return out;
}

export interface PriceBounds {
  /** Floor agreed with the owner, centimes. */
  floorCents: number;
  ceilingCents: number;
}

/** Floor ≤ ceiling, at least 1 MAD, at most 1 000 000 MAD. */
export function boundsError(b: PriceBounds): string | null {
  if (!Number.isInteger(b.floorCents) || !Number.isInteger(b.ceilingCents)) return "Montants invalides.";
  if (b.floorCents < MIN_NIGHTLY_CENTS) return "Le prix plancher doit être d'au moins 1 MAD.";
  if (b.ceilingCents > 100_000_000) return "Le prix plafond est trop élevé.";
  if (b.floorCents > b.ceilingCents) return "Le prix plancher doit être inférieur ou égal au prix plafond.";
  return null;
}

/** Bounds of the daily cap of the automatic mode, in basis points (1 % … 100 %). */
export const DAILY_CAP_BPS_MIN = 100;
export const DAILY_CAP_BPS_MAX = 10_000;
export const DEFAULT_DAILY_CAP_BPS = 1_000;

export type ReasonCode = "EVENT" | "HIGH_OCCUPANCY" | "LOW_OCCUPANCY" | "LAST_MINUTE" | "FAR_FUTURE" | "GAP" | "MARKET" | "FLOOR" | "CEILING";

export interface Reason {
  code: ReasonCode;
  label: string;
  /** The percentage it contributed, when it is one. */
  bps?: number;
  /** The fixed amount it contributed, or for FLOOR / CEILING the bound. */
  cents?: number;
}

export interface NightContext {
  night: string;
  /** The engine's price of the night without any revenue price (base + seasons and events of Prix). */
  referenceCents: number;
  /** Days between today and the night (0 = tonight). */
  leadDays: number;
  /** Occupancy of the window around the night (basis points), null when nothing is available in it. */
  occupancyBps: number | null;
  /** Length of the isolated free run the night is in, null when it isn't in one. */
  gapLength: number | null;
  /** The minimum stay for a stay with this night, without revenue prices (listing's raised by Prix). */
  minNights: number;
  /** The revenue events covering the night. */
  events: readonly RevenueEventInput[];
  /** V2-4: the comparable homes' signal for the night (null / absent: none, or off). */
  market?: MarketSignal | null;
}

export interface NightSuggestion {
  night: string;
  suggestedCents: number;
  /** A lower minimum stay for the night (isolated gap), null when unchanged. */
  suggestedMinNights: number | null;
  reasons: Reason[];
}

/** Integer division rounded half up, for den > 0 (and any sign of num: half up means toward +∞ on .5). */
export function divRoundHalfUp(num: number, den: number): number {
  return Math.floor((2 * num + den) / (2 * den));
}

const signed = (bps: number) => `${bps > 0 ? "+" : bps < 0 ? "−" : ""}${fmtPercent(Math.abs(bps))} %`;
function fmtPercent(bps: number): string {
  const whole = Math.floor(bps / 100);
  const rest = bps % 100;
  return rest === 0 ? String(whole) : `${whole},${String(rest).padStart(2, "0").replace(/0$/, "")}`;
}
function fmtCents(cents: number): string {
  const abs = Math.abs(cents);
  const grouped = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const rest = abs % 100;
  return `${grouped}${rest ? `,${String(rest).padStart(2, "0")}` : ""} MAD`;
}
const signedCents = (c: number) => `${c >= 0 ? "+" : "−"}${fmtCents(c)}`;

/** What an event changes on a reference price, in centimes (signed). */
export function eventDelta(referenceCents: number, a: RevenueEventAdjustment): number {
  return a.type === "FIXED" ? a.cents : divRoundHalfUp(referenceCents * a.bps, 10_000);
}

/** The event that applies to a night: the one moving the price the most; ties → earliest start, then name, then id. */
export function pickEvent(referenceCents: number, events: readonly RevenueEventInput[]): RevenueEventInput | null {
  let best: RevenueEventInput | null = null;
  for (const e of events) {
    if (!best) {
      best = e;
      continue;
    }
    const d = Math.abs(eventDelta(referenceCents, e.adjustment)) - Math.abs(eventDelta(referenceCents, best.adjustment));
    if (d > 0 || (d === 0 && (e.startDate < best.startDate || (e.startDate === best.startDate && (e.name < best.name || (e.name === best.name && e.id < best.id)))))) best = e;
  }
  return best;
}

export function eventCoversNight(e: Pick<RevenueEventInput, "startDate" | "endDate">, night: string): boolean {
  return ruleCoversNight({ startDate: e.startDate, endDate: e.endDate, recurring: false }, night);
}

/** Clamp to [floor, ceiling], never under 1 MAD. */
export function clampPrice(cents: number, b: PriceBounds): number {
  return Math.max(MIN_NIGHTLY_CENTS, Math.min(b.ceilingCents, Math.max(b.floorCents, cents)));
}

/**
 * The reference price with Σ percentages and Σ fixed amounts: reference × (1 + Σbps / 10 000) + Σcents, rounded once
 * to the whole dirham (half up). Σbps is kept within −90 % … +500 %. Never negative.
 */
export function combine(referenceCents: number, totalBps: number, totalCents: number): number {
  const bps = Math.min(PERCENT_BPS_MAX, Math.max(PERCENT_BPS_MIN, totalBps));
  // In 1/10 000 of a centime, then to the dirham (100 centimes) in one rounding: exact for the amounts of a night.
  const num = referenceCents * (10_000 + bps) + totalCents * 10_000;
  return Math.max(0, divRoundHalfUp(num, 1_000_000) * 100);
}

/** The suggested price of one free night, with its reasons in the order they were applied. */
export function suggestNight(ctx: NightContext, params: RevenueParams, bounds: PriceBounds): NightSuggestion {
  const reasons: Reason[] = [];
  let bps = 0;
  let cents = 0;

  const moving = ctx.events.filter((e) => (e.adjustment.type === "FIXED" ? e.adjustment.cents : e.adjustment.bps) !== 0);
  const event = pickEvent(ctx.referenceCents, moving);
  if (event) {
    const others = moving.length - 1;
    const tail = `${event.toVerify ? " (dates à vérifier)" : ""}${others > 0 ? ` ; ${others} autre${others > 1 ? "s" : ""} non cumulé${others > 1 ? "s" : ""}` : ""}`;
    if (event.adjustment.type === "PERCENT") {
      bps += event.adjustment.bps;
      reasons.push({ code: "EVENT", label: `Événement « ${event.name} » ${signed(event.adjustment.bps)}${tail}`, bps: event.adjustment.bps });
    } else {
      cents += event.adjustment.cents;
      reasons.push({ code: "EVENT", label: `Événement « ${event.name} » ${signedCents(event.adjustment.cents)}${tail}`, cents: event.adjustment.cents });
    }
  }

  if (ctx.occupancyBps !== null && ctx.leadDays < params.occupancyHorizonDays) {
    const occ = `${fmtPercent(ctx.occupancyBps)} %`;
    const who = params.occupancyScope === "HOME" ? "du logement" : "de l'agence";
    if (ctx.occupancyBps >= params.highOccupancyBps && params.highOccupancyAdjBps !== 0) {
      bps += params.highOccupancyAdjBps;
      reasons.push({ code: "HIGH_OCCUPANCY", label: `Remplissage ${who} élevé (${occ}) ${signed(params.highOccupancyAdjBps)}`, bps: params.highOccupancyAdjBps });
    } else if (ctx.occupancyBps <= params.lowOccupancyBps && params.lowOccupancyAdjBps !== 0) {
      bps += params.lowOccupancyAdjBps;
      reasons.push({ code: "LOW_OCCUPANCY", label: `Remplissage ${who} faible (${occ}) ${signed(params.lowOccupancyAdjBps)}`, bps: params.lowOccupancyAdjBps });
    }
  }

  if (params.lastMinuteDays > 0 && ctx.leadDays < params.lastMinuteDays && params.lastMinuteAdjBps !== 0) {
    bps += params.lastMinuteAdjBps;
    reasons.push({ code: "LAST_MINUTE", label: `Dernière minute (${ctx.leadDays === 0 ? "ce soir" : `dans ${ctx.leadDays} j`}) ${signed(params.lastMinuteAdjBps)}`, bps: params.lastMinuteAdjBps });
  } else if (params.farFutureDays > 0 && ctx.leadDays >= params.farFutureDays && params.farFutureAdjBps !== 0) {
    bps += params.farFutureAdjBps;
    reasons.push({ code: "FAR_FUTURE", label: `Réservation lointaine (dans ${ctx.leadDays} j) ${signed(params.farFutureAdjBps)}`, bps: params.farFutureAdjBps });
  }

  let suggestedMinNights: number | null = null;
  if (ctx.gapLength !== null && ctx.gapLength <= params.gapMaxNights) {
    if (params.gapAdjBps !== 0) bps += params.gapAdjBps;
    const lower = params.gapMinStay && ctx.gapLength < ctx.minNights;
    if (lower) suggestedMinNights = ctx.gapLength;
    if (params.gapAdjBps !== 0 || lower) {
      const n = ctx.gapLength;
      reasons.push({
        code: "GAP",
        label: `Nuit${n > 1 ? "s" : ""} isolée${n > 1 ? "s" : ""} entre deux réservations (${n})${params.gapAdjBps !== 0 ? ` ${signed(params.gapAdjBps)}` : ""}${lower ? ` ; séjour minimum ${n} nuit${n > 1 ? "s" : ""}` : ""}`,
        ...(params.gapAdjBps !== 0 && { bps: params.gapAdjBps }),
      });
    }
  }

  const priced = reasons.some((r) => r.bps !== undefined || r.cents !== undefined);
  let raw = priced ? combine(ctx.referenceCents, bps, cents) : ctx.referenceCents;
  if (ctx.market) {
    const m = ctx.market;
    const pulled = Math.max(0, divRoundHalfUp(raw + marketPull(raw, m), 100) * 100);
    if (pulled !== raw) {
      reasons.push({
        code: "MARKET",
        label: `Marché du quartier : médiane ${fmtCents(m.medianCents)} (${m.samples} comparable${m.samples > 1 ? "s" : ""}, remplissage ${fmtPercent(m.occupancyBps)} %), poids ${fmtPercent(m.weightBps)} % ${signedCents(pulled - raw)}`,
        cents: pulled - raw,
      });
      raw = pulled;
    }
  }
  const clamped = clampPrice(raw, bounds);
  if (clamped > raw && clamped === bounds.floorCents) reasons.push({ code: "FLOOR", label: `Ramené au prix plancher (${fmtCents(bounds.floorCents)})`, cents: bounds.floorCents });
  if (clamped < raw) reasons.push({ code: "CEILING", label: `Ramené au prix plafond (${fmtCents(bounds.ceilingCents)})`, cents: bounds.ceilingCents });
  return { night: ctx.night, suggestedCents: clamped, suggestedMinNights, reasons };
}

/**
 * The automatic mode's daily cap: from `currentCents` toward `targetCents`, by at most capBps of the current price
 * (rounded down to the whole dirham, at least 1 MAD), then clamped to [floor, ceiling] — the bounds always win over
 * the cap (a floor raised above today's price applies at once).
 */
export function applyDailyCap(currentCents: number, targetCents: number, capBps: number, bounds: PriceBounds): number {
  const maxMove = Math.max(100, Math.floor((currentCents * capBps) / 1_000_000) * 100);
  const delta = targetCents - currentCents;
  const moved = Math.abs(delta) <= maxMove ? targetCents : currentCents + Math.sign(delta) * maxMove;
  return clampPrice(moved, bounds);
}

/**
 * The isolated gaps of a home: for each free night of `nights` (in order, consecutive) that is in a free run of at
 * most maxNights nights with a booked night right before and right after it, the run's length. Runs touching either
 * end of `nights` are not isolated (what lies beyond is unknown): pass a few nights more than the horizon on each side.
 */
export function isolatedGaps(nights: readonly string[], booked: ReadonlySet<string>, maxNights: number): Map<string, number> {
  const out = new Map<string, number>();
  if (maxNights <= 0) return out;
  let i = 0;
  while (i < nights.length) {
    if (booked.has(nights[i])) {
      i++;
      continue;
    }
    let j = i;
    while (j < nights.length && !booked.has(nights[j])) j++;
    const len = j - i;
    if (i > 0 && j < nights.length && len <= maxNights) for (let k = i; k < j; k++) out.set(nights[k], len);
    i = j;
  }
  return out;
}

/** The window of nights around a night for the occupancy: [first, end) (end exclusive). */
export function occupancyWindow(night: string, windowDays: number): { from: string; end: string } {
  const from = addNights(night, -Math.floor(windowDays / 2));
  return { from, end: addNights(from, windowDays) };
}

/**
 * A suggestion is worth showing when it changes the live price (by a centime or more) or the live minimum stay
 * (`targetMinNights`: the suggested lowered minimum, or the minimum without revenue prices when there is none).
 */
export function isChange(currentCents: number, currentMinNights: number, suggestedCents: number, targetMinNights: number): boolean {
  return suggestedCents !== currentCents || targetMinNights !== currentMinNights;
}

/** The signed change of a price in basis points of the current one (rounded half up), for display. */
export function changeBps(currentCents: number, nextCents: number): number {
  if (currentCents <= 0) return 0;
  return divRoundHalfUp((nextCents - currentCents) * 10_000, currentCents);
}

/** Parses a stored reasons column; anything else reads as no reason. */
export function parseReasons(json: unknown): Reason[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((x) => (x && typeof x === "object" && typeof (x as Reason).label === "string" && typeof (x as Reason).code === "string" ? [x as Reason] : []));
}
