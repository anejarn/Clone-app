import { marginBps, marginOf, MAX_COUNT, MAX_TOTAL_CENTS, MAX_UNIT_CENTS } from "@/lib/concierge/pricing";
import { madToCents } from "@/lib/syndic/params";

/**
 * Services aux résidents (V2-6), money: pure integer arithmetic on centimes of dirham, as the conciergerie
 * (lib/concierge/pricing.ts, whose margin rules are reused: margin = sale − cost, never negative; margin rate on the
 * sale price, for display only).
 *
 * - A devis (maintenance) is a list of lines: label, quantity, the resident's unit price and the unit cost (partner,
 *   parts). Line total = quantity × unit price, line cost = quantity × unit cost; the devis total is the exact sum of its
 *   lines, its margin the total minus the cost. At most MAX_QUOTE_LINES lines, totals capped like the conciergerie.
 * - A catalogue service (gas bottles, a cleaning package, a monitoring visit) is unit price × quantity, cost the same.
 */

export const MAX_QUOTE_LINES = 30;
export const MAX_LABEL = 160;

export interface QuoteLineInput {
  label: string;
  quantity: number;
  unitCents: number;
  costUnitCents: number;
}

export interface QuoteLine extends QuoteLineInput {
  totalCents: number;
  costCents: number;
}

export interface QuoteTotals {
  lines: QuoteLine[];
  totalCents: number;
  costTotalCents: number;
  marginCents: number;
  /** Margin rate in basis points of the total; null when the total is 0. */
  marginBps: number | null;
}

export type QuoteProblem = "NO_LINES" | "TOO_MANY_LINES" | "LABEL" | "QUANTITY" | "AMOUNT" | "NEGATIVE_MARGIN" | "TOO_LARGE";

export type QuoteResult = { ok: true; totals: QuoteTotals } | { ok: false; problem: QuoteProblem; line?: number };

const isCents = (n: unknown, max = MAX_UNIT_CENTS): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= max;

/** The devis' totals, or the first problem (with the 0-based line it is on). */
export function quoteTotals(input: readonly QuoteLineInput[]): QuoteResult {
  if (input.length === 0) return { ok: false, problem: "NO_LINES" };
  if (input.length > MAX_QUOTE_LINES) return { ok: false, problem: "TOO_MANY_LINES" };
  const lines: QuoteLine[] = [];
  let total = 0;
  let cost = 0;
  for (const [i, l] of input.entries()) {
    const label = typeof l.label === "string" ? l.label.trim() : "";
    if (!label || label.length > MAX_LABEL) return { ok: false, problem: "LABEL", line: i };
    if (!Number.isSafeInteger(l.quantity) || l.quantity < 1 || l.quantity > MAX_COUNT) return { ok: false, problem: "QUANTITY", line: i };
    if (!isCents(l.unitCents) || !isCents(l.costUnitCents)) return { ok: false, problem: "AMOUNT", line: i };
    const lineTotal = l.quantity * l.unitCents;
    const lineCost = l.quantity * l.costUnitCents;
    lines.push({ label, quantity: l.quantity, unitCents: l.unitCents, costUnitCents: l.costUnitCents, totalCents: lineTotal, costCents: lineCost });
    total += lineTotal;
    cost += lineCost;
    if (total > MAX_TOTAL_CENTS || cost > MAX_TOTAL_CENTS) return { ok: false, problem: "TOO_LARGE" };
  }
  // One line may be sold below its cost (a free travel fee) as long as the devis as a whole is not.
  if (cost > total) return { ok: false, problem: "NEGATIVE_MARGIN" };
  const m = marginOf(total, cost);
  return { ok: true, totals: { lines, totalCents: total, costTotalCents: cost, marginCents: m.marginCents, marginBps: marginBps(total, m.marginCents) } };
}

/** The totals of a catalogue service: unit price × quantity, unit cost × quantity (cost ≤ price, checked). */
export function catalogueTotals(unitCents: number, costUnitCents: number, quantity: number): { saleTotalCents: number; costTotalCents: number; marginCents: number } {
  if (!isCents(unitCents) || !isCents(costUnitCents)) throw new RangeError(`not an amount of centimes: ${unitCents}, ${costUnitCents}`);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_COUNT) throw new RangeError(`not a quantity between 1 and ${MAX_COUNT}: ${quantity}`);
  const m = marginOf(unitCents * quantity, costUnitCents * quantity);
  return { saleTotalCents: m.saleTotalCents, costTotalCents: m.partnerTotalCents, marginCents: m.marginCents };
}

/**
 * The devis editor's rows (strings as typed: « 1 250,50 », « 3 ») → lines. Empty rows (no label, no amount) are
 * skipped; a row that is half filled is an AMOUNT / QUANTITY / LABEL problem. Costs may be left empty (0).
 */
export function parseQuoteRows(rows: readonly { label?: unknown; quantity?: unknown; unit?: unknown; cost?: unknown }[]): { ok: true; lines: QuoteLineInput[] } | { ok: false; problem: QuoteProblem; line: number } {
  const lines: QuoteLineInput[] = [];
  for (const [i, r] of rows.entries()) {
    const label = typeof r.label === "string" ? r.label.trim() : "";
    const unitRaw = typeof r.unit === "string" ? r.unit.trim() : "";
    const costRaw = typeof r.cost === "string" ? r.cost.trim() : "";
    const qtyRaw = typeof r.quantity === "string" ? r.quantity.trim() : "";
    if (!label && !unitRaw && !costRaw) continue;
    if (!label) return { ok: false, problem: "LABEL", line: i };
    const quantity = qtyRaw === "" ? 1 : /^\d{1,3}$/.test(qtyRaw) ? Number(qtyRaw) : NaN;
    if (!Number.isSafeInteger(quantity) || quantity < 1) return { ok: false, problem: "QUANTITY", line: i };
    const unitCents = madToCents(unitRaw, { allowZero: true });
    const costUnitCents = costRaw === "" ? 0 : madToCents(costRaw, { allowZero: true });
    if (unitCents === null || costUnitCents === null) return { ok: false, problem: "AMOUNT", line: i };
    lines.push({ label, quantity, unitCents, costUnitCents });
  }
  return { ok: true, lines };
}

/** Stored lines (resident_quotes.lines) back to typed lines; anything malformed is dropped. */
export function readQuoteLines(v: unknown): QuoteLine[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x) => {
    const l = x as Partial<QuoteLine>;
    return typeof l?.label === "string" && isCents(l.unitCents) && isCents(l.costUnitCents) && Number.isSafeInteger(l.quantity) && isCents(l.totalCents, MAX_TOTAL_CENTS) && isCents(l.costCents, MAX_TOTAL_CENTS)
      ? [{ label: l.label, quantity: l.quantity!, unitCents: l.unitCents, costUnitCents: l.costUnitCents, totalCents: l.totalCents, costCents: l.costCents }]
      : [];
  });
}

/** Whether a devis can still be accepted on `todayIso` (its last valid day included). */
export function quoteValid(validUntilIso: string, todayIso: string): boolean {
  return todayIso <= validUntilIso;
}
