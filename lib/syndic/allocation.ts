import { allocate, applyBps } from "../finance/rounding";

/**
 * Sharing a copropriété's charges (V2-5), in integer centimes of dirham. Every share is computed with the largest
 * remainder method (lib/finance/rounding.ts `allocate`): each part gets the floor of its exact quota, the centimes left
 * over go one by one to the largest remainders (ties: the earliest part in the order given — lots are given sorted by
 * their number, owners by id). The parts therefore always add up exactly to the amount shared, at every level:
 *
 * 1. an annual amount → the periods of the year (callsPerYear equal weights: the first periods take the extra centimes);
 * 2. a key's amount for the period → the lots, by their tantièmes in that key (a lot with 0 tantièmes, or absent from
 *    the key, gets 0; a key whose tantièmes don't add up to its declared total is refused before any call);
 * 3. a lot's amount for one key → its owners, by their shares (basis points adding up to 10 000);
 * 4. the fonds de travaux: rate × the annual budget (rounded to the centime, halves away from zero), shared over the
 *    periods like a budget line, then by the general key.
 *
 * 5. sale of a lot during the year (« mutation »): the lot's ownership periods have dates (the day of the sale is the
 *    buyer's first day). A call goes to the owners at its issue date (ownersAt). At the year-end regularisation the
 *    lot's actual share of each key is split between its successive owners pro rata temporis — by the days each period
 *    covers in the calendar year (366 in a leap year), largest remainder, the earliest period first on ties — then
 *    between the owners of each period by share; every owner is given back the provisions they were called. This rule
 *    is NOT a verified legal rule: « à faire valider par un juriste » (docs/SYNDIC.md § 2 and § 6).
 *
 * A call item (one lot, one owner) carries its amount per key (detail): budgetCents is their sum, worksFundCents the
 * owner's part of the fonds de travaux, amountCents both. Pure functions, no I/O.
 */

export interface LotTantiemes {
  lotId: string;
  tantiemes: number;
}

export interface OwnerShare {
  ownerId: string;
  /** Basis points of the lot (10 000 = the whole lot). */
  shareBps: number;
}

export interface KeyCheck {
  sum: number;
  total: number;
  ok: boolean;
  /** sum − total (positive: too many tantièmes). */
  diff: number;
}

export const FULL_SHARE_BPS = 10_000;

/** Whether a key's tantièmes add up to its declared total (e.g. 1000 or 10000). */
export function checkKey(totalTantiemes: number, shares: readonly number[]): KeyCheck {
  if (!Number.isSafeInteger(totalTantiemes) || totalTantiemes <= 0) throw new RangeError(`invalid key total: ${totalTantiemes}`);
  let sum = 0;
  for (const s of shares) {
    if (!Number.isSafeInteger(s) || s < 0) throw new RangeError(`invalid tantièmes: ${s}`);
    sum += s;
  }
  return { sum, total: totalTantiemes, ok: sum === totalTantiemes, diff: sum - totalTantiemes };
}

/** Whether a lot's owners' shares add up to 10 000 basis points (and none is out of range). */
export function checkOwnerShares(shares: readonly OwnerShare[]): boolean {
  if (shares.length === 0) return false;
  let sum = 0;
  for (const s of shares) {
    if (!Number.isSafeInteger(s.shareBps) || s.shareBps < 1 || s.shareBps > FULL_SHARE_BPS) return false;
    sum += s.shareBps;
  }
  return sum === FULL_SHARE_BPS;
}

/** An annual amount over `periods` periods (exact; the first periods take the extra centimes). */
export function splitOverPeriods(annualCents: number, periods: number): number[] {
  if (!Number.isSafeInteger(periods) || periods < 1) throw new RangeError(`invalid number of periods: ${periods}`);
  return allocate(annualCents, Array.from({ length: periods }, () => 1));
}

/** One period's share (1-based index) of an annual amount. */
export function periodShare(annualCents: number, periods: number, index: number): number {
  if (!Number.isSafeInteger(index) || index < 1 || index > periods) throw new RangeError(`invalid period ${index} of ${periods}`);
  return splitOverPeriods(annualCents, periods)[index - 1];
}

/** `amount` between the lots of a key by their tantièmes; lots in the order given. All-zero tantièmes: refused unless 0. */
export function allocateByTantiemes(amountCents: number, lots: readonly LotTantiemes[]): Map<string, number> {
  const ids = new Set<string>();
  for (const l of lots) {
    if (ids.has(l.lotId)) throw new RangeError(`lot listed twice: ${l.lotId}`);
    ids.add(l.lotId);
  }
  const parts = allocate(amountCents, lots.map((l) => l.tantiemes));
  return new Map(lots.map((l, i) => [l.lotId, parts[i]]));
}

/** A lot's amount between its owners by share (must add up to 10 000). */
export function allocateByOwners(amountCents: number, owners: readonly OwnerShare[]): Map<string, number> {
  if (!checkOwnerShares(owners)) throw new RangeError("owners' shares must add up to 10000 basis points");
  const parts = allocate(amountCents, owners.map((o) => o.shareBps));
  return new Map(owners.map((o, i) => [o.ownerId, parts[i]]));
}

/** The fonds de travaux of a year: rate (basis points) × the annual provisional budget, rounded to the centime. */
export function annualWorksFund(annualBudgetCents: number, worksFundBps: number): number {
  if (!Number.isSafeInteger(worksFundBps) || worksFundBps < 0 || worksFundBps > 10_000) throw new RangeError(`invalid works fund rate: ${worksFundBps}`);
  return applyBps(annualBudgetCents, worksFundBps);
}

export interface CallItem {
  lotId: string;
  ownerId: string;
  /** Budget part per key id (centimes). */
  detail: Record<string, number>;
  budgetCents: number;
  worksFundCents: number;
  amountCents: number;
}

export interface CallInput {
  /** The amount of the call per key (centimes): budget parts of the period, or an exceptional amount. */
  byKey: ReadonlyMap<string, number>;
  /** Fonds de travaux of the call and the key it is shared by (the general key). */
  worksFund?: { cents: number; keyId: string } | null;
  /** Lots and tantièmes of each key used (lots sorted by number). */
  keys: ReadonlyMap<string, readonly LotTantiemes[]>;
  /** Owners of each lot (sorted by owner id), shares adding up to 10 000. */
  owners: ReadonlyMap<string, readonly OwnerShare[]>;
}

export interface CallResult {
  items: CallItem[];
  totalCents: number;
  budgetCents: number;
  worksFundCents: number;
}

/**
 * The items of a call (one per lot and owner, zero items left out), adding up exactly to its total. Throws when a key
 * is unknown, when a lot that receives an amount has no owners (or shares not adding up to 10 000), or when a key with
 * a non-zero amount has only zero tantièmes.
 */
export function computeCall(input: CallInput): CallResult {
  // lotId → keyId → cents (budget) and lotId → cents (works fund).
  const perLot = new Map<string, Map<string, number>>();
  const fundPerLot = new Map<string, number>();
  const lotOrder: string[] = [];
  const touch = (lotId: string) => {
    if (!perLot.has(lotId)) {
      perLot.set(lotId, new Map());
      lotOrder.push(lotId);
    }
    return perLot.get(lotId)!;
  };
  let budgetCents = 0;
  for (const [keyId, cents] of input.byKey) {
    const lots = input.keys.get(keyId);
    if (!lots) throw new RangeError(`unknown key: ${keyId}`);
    budgetCents += cents;
    for (const [lotId, part] of allocateByTantiemes(cents, lots)) {
      if (part === 0) continue;
      const m = touch(lotId);
      m.set(keyId, (m.get(keyId) ?? 0) + part);
    }
  }
  let worksFundCents = 0;
  if (input.worksFund && input.worksFund.cents !== 0) {
    const lots = input.keys.get(input.worksFund.keyId);
    if (!lots) throw new RangeError(`unknown key: ${input.worksFund.keyId}`);
    worksFundCents = input.worksFund.cents;
    for (const [lotId, part] of allocateByTantiemes(worksFundCents, lots)) {
      if (part === 0) continue;
      touch(lotId);
      fundPerLot.set(lotId, (fundPerLot.get(lotId) ?? 0) + part);
    }
  }
  const items: CallItem[] = [];
  for (const lotId of lotOrder) {
    const owners = input.owners.get(lotId);
    if (!owners || !checkOwnerShares(owners)) throw new RangeError(`lot without owners or with shares not adding up to 10000: ${lotId}`);
    const byOwner = new Map<string, CallItem>(owners.map((o) => [o.ownerId, { lotId, ownerId: o.ownerId, detail: {}, budgetCents: 0, worksFundCents: 0, amountCents: 0 }]));
    for (const [keyId, cents] of perLot.get(lotId)!) {
      for (const [ownerId, part] of allocateByOwners(cents, owners)) {
        const it = byOwner.get(ownerId)!;
        if (part !== 0) it.detail[keyId] = (it.detail[keyId] ?? 0) + part;
        it.budgetCents += part;
      }
    }
    const fund = fundPerLot.get(lotId) ?? 0;
    if (fund !== 0) for (const [ownerId, part] of allocateByOwners(fund, owners)) byOwner.get(ownerId)!.worksFundCents += part;
    for (const it of byOwner.values()) {
      it.amountCents = it.budgetCents + it.worksFundCents;
      if (it.amountCents !== 0 || it.budgetCents !== 0 || it.worksFundCents !== 0) items.push(it);
    }
  }
  return { items, totalCents: budgetCents + worksFundCents, budgetCents, worksFundCents };
}

export interface BudgetLineInput {
  keyId: string;
  /** Annual amount of the line. */
  amountCents: number;
}

/** What a provisional call of period `index` asks, per key, and its fonds de travaux. */
export function provisionalAmounts(lines: readonly BudgetLineInput[], periods: number, index: number, worksFundBps: number): { byKey: Map<string, number>; worksFundCents: number; budgetCents: number } {
  const annualByKey = new Map<string, number>();
  let annual = 0;
  for (const l of lines) {
    if (!Number.isSafeInteger(l.amountCents) || l.amountCents < 0) throw new RangeError(`invalid budget line amount: ${l.amountCents}`);
    annualByKey.set(l.keyId, (annualByKey.get(l.keyId) ?? 0) + l.amountCents);
    annual += l.amountCents;
  }
  const byKey = new Map<string, number>();
  let budgetCents = 0;
  for (const [keyId, cents] of annualByKey) {
    const part = periodShare(cents, periods, index);
    byKey.set(keyId, part);
    budgetCents += part;
  }
  return { byKey, budgetCents, worksFundCents: periodShare(annualWorksFund(annual, worksFundBps), periods, index) };
}

export interface ProvisionCalled {
  lotId: string;
  ownerId: string;
  /** Per key, what the PROVISIONAL calls of the year asked this owner for this lot (budget parts, not the works fund). */
  detail: Record<string, number>;
}

export interface RegularisationItem {
  lotId: string;
  ownerId: string;
  /** Per key: actual share − provisions called (negative: a credit). */
  detail: Record<string, number>;
  amountCents: number;
}

// ---------- Ownership periods (sale of a lot during the year) ----------

/** Who owned a lot from `start` to `end`, both included (yyyy-MM-dd); null start: since the origin; null end: still. */
export interface OwnershipPeriod {
  start: string | null;
  end: string | null;
  owners: readonly OwnerShare[];
}

/** A period's part of a year: its owners and the number of days they bear. */
export interface OwnershipSegment {
  owners: readonly OwnerShare[];
  days: number;
}

const DAY_MS = 86_400_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function dayNumber(iso: string): number {
  if (!ISO_DAY.test(iso)) throw new RangeError(`not a yyyy-MM-dd day: ${iso}`);
  const t = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== iso) throw new RangeError(`not a calendar day: ${iso}`);
  return Math.round(t / DAY_MS);
}

/** 365, or 366 in a leap year. */
export function daysInYear(year: number): number {
  if (!Number.isSafeInteger(year) || year < 1900 || year > 2200) throw new RangeError(`invalid year: ${year}`);
  return dayNumber(`${year}-12-31`) - dayNumber(`${year}-01-01`) + 1;
}

/** Periods sorted by start (null first), checked: each start ≤ end, none overlaps the next. */
function sortedPeriods(periods: readonly OwnershipPeriod[]): { from: number; to: number; owners: readonly OwnerShare[] }[] {
  const list = periods.map((p) => ({ from: p.start === null ? -Infinity : dayNumber(p.start), to: p.end === null ? Infinity : dayNumber(p.end), owners: p.owners })).sort((a, b) => a.from - b.from);
  list.forEach((p, i) => {
    if (p.from > p.to) throw new RangeError("an ownership period ends before it starts");
    if (i > 0 && p.from <= list[i - 1].to) throw new RangeError("ownership periods overlap");
  });
  return list;
}

/** The owners of a lot on `date`: those of the period that covers it, else null (the caller falls back to the current owners). */
export function ownersAt(periods: readonly OwnershipPeriod[], date: string): readonly OwnerShare[] | null {
  const d = dayNumber(date);
  return sortedPeriods(periods).find((p) => p.from <= d && d <= p.to)?.owners ?? null;
}

/**
 * The periods of a lot cut to the calendar year `year`: one segment per period that has days in the year, in order,
 * with its number of days; the segments' days add up to the days of the year. Days no period covers (a lot without a
 * recorded owner for a while) go to the next period — to the previous one after the last. No period in the year: [].
 */
export function ownershipSegments(year: number, periods: readonly OwnershipPeriod[]): OwnershipSegment[] {
  const total = daysInYear(year);
  const first = dayNumber(`${year}-01-01`);
  const last = first + total - 1;
  const out: OwnershipSegment[] = [];
  let cursor = first;
  for (const p of sortedPeriods(periods)) {
    if (p.to < first || p.from > last) continue;
    const to = Math.min(p.to, last);
    // From the cursor: the days before this period that nobody covers are borne by it.
    out.push({ owners: p.owners, days: to - cursor + 1 });
    cursor = to + 1;
  }
  if (out.length && cursor <= last) out[out.length - 1] = { owners: out[out.length - 1].owners, days: out[out.length - 1].days + (last - cursor + 1) };
  return out;
}

/**
 * A lot's amount for one key over a year, between its successive owners: by the days of each segment (largest
 * remainder, the earliest segment first on ties), then inside a segment by the owners' shares (which must add up to
 * 10 000). An owner present in several segments gets the sum. The parts add up exactly to the amount.
 */
export function allocateByOwnershipDays(amountCents: number, segments: readonly OwnershipSegment[]): Map<string, number> {
  if (segments.length === 0) throw new RangeError("no ownership period to share the amount between");
  for (const s of segments) if (!Number.isSafeInteger(s.days) || s.days < 0) throw new RangeError(`invalid number of days: ${s.days}`);
  const perSegment = allocate(amountCents, segments.map((s) => s.days));
  const out = new Map<string, number>();
  segments.forEach((s, i) => {
    if (perSegment[i] === 0 && s.days === 0) return;
    for (const [ownerId, part] of allocateByOwners(perSegment[i], s.owners)) out.set(ownerId, (out.get(ownerId) ?? 0) + part);
  });
  return out;
}

/**
 * Year-end regularisation: for each key, the actual expenses of the year are shared between the lots by tantièmes,
 * then between the lot's owners; from each (lot, owner, key) the provisions called are taken off. Positive: the owner
 * owes more; negative: a credit. The items add up exactly to (actual − provisions called). The fonds de travaux is not
 * regularised (it is a fund, not a provision for expenses).
 *
 * A lot's owners: with `segments` for the lot (its ownership periods cut to the year: ownershipSegments), the lot's
 * actual share is split pro rata temporis between its successive owners (allocateByOwnershipDays) — each one bears the
 * days they owned the lot and gets back the provisions they were called (« à faire valider », docs/SYNDIC.md). Without
 * segments (no dated change recorded), the lot's current owners bear the whole year, as before.
 */
export function computeRegularisation(input: { actualByKey: ReadonlyMap<string, number>; keys: ReadonlyMap<string, readonly LotTantiemes[]>; owners: ReadonlyMap<string, readonly OwnerShare[]>; called: readonly ProvisionCalled[]; segments?: ReadonlyMap<string, readonly OwnershipSegment[]> }): { items: RegularisationItem[]; totalCents: number; actualCents: number; calledCents: number } {
  // A lot with dated periods is first given whole to a stand-in owner, then split by days.
  const STAND_IN = "\u0001period";
  const dated = new Map([...(input.segments ?? [])].filter(([, s]) => s.length > 0));
  const owners = new Map(input.owners);
  for (const lotId of dated.keys()) owners.set(lotId, [{ ownerId: STAND_IN, shareBps: FULL_SHARE_BPS }]);
  const actual = computeCall({ byKey: input.actualByKey, keys: input.keys, owners });
  const map = new Map<string, RegularisationItem>();
  const order: string[] = [];
  const get = (lotId: string, ownerId: string) => {
    const k = `${lotId}\u0000${ownerId}`;
    let it = map.get(k);
    if (!it) {
      it = { lotId, ownerId, detail: {}, amountCents: 0 };
      map.set(k, it);
      order.push(k);
    }
    return it;
  };
  for (const a of actual.items) {
    if (a.ownerId !== STAND_IN) {
      const it = get(a.lotId, a.ownerId);
      for (const [keyId, c] of Object.entries(a.detail)) it.detail[keyId] = (it.detail[keyId] ?? 0) + c;
      continue;
    }
    for (const [keyId, c] of Object.entries(a.detail)) {
      for (const [ownerId, part] of allocateByOwnershipDays(c, dated.get(a.lotId)!)) {
        const it = get(a.lotId, ownerId);
        if (part !== 0) it.detail[keyId] = (it.detail[keyId] ?? 0) + part;
      }
    }
  }
  let calledCents = 0;
  for (const c of input.called) {
    const it = get(c.lotId, c.ownerId);
    for (const [keyId, v] of Object.entries(c.detail)) {
      if (!Number.isSafeInteger(v)) throw new RangeError(`invalid called amount: ${v}`);
      it.detail[keyId] = (it.detail[keyId] ?? 0) - v;
      calledCents += v;
    }
  }
  const items: RegularisationItem[] = [];
  let total = 0;
  for (const k of order) {
    const it = map.get(k)!;
    for (const [keyId, v] of Object.entries(it.detail)) if (v === 0) delete it.detail[keyId];
    it.amountCents = Object.values(it.detail).reduce((s, v) => s + v, 0);
    total += it.amountCents;
    if (it.amountCents !== 0 || Object.keys(it.detail).length > 0) items.push(it);
  }
  return { items, totalCents: total, actualCents: actual.budgetCents, calledCents };
}
