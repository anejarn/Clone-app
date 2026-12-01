/**
 * A copropriétaire's account (V2-5): what was called, what was paid, how each payment settles the calls. Pure.
 *
 * Allocation rule: the oldest call first. The owner's credits (payments not cancelled, in the order received, and the
 * negative items of a regularisation — a credit — at their call's issue date) form one pool, applied to the positive
 * items in order of due date, then issue date, then the order given; a partial payment leaves the item partly paid.
 * What is left once every item is settled is a credit (an advance), applied automatically to the next calls. The
 * allocation is recomputed from the rows every time (never stored), so a cancelled payment or a new call is reflected
 * at once and the result never depends on the order things were typed in.
 */

export interface DebtInput {
  id: string;
  /** yyyy-MM-dd */
  dueDate: string;
  /** yyyy-MM-dd */
  issueDate: string;
  amountCents: number;
}

export interface CreditInput {
  id: string;
  /** yyyy-MM-dd */
  date: string;
  amountCents: number;
}

export interface Allocation {
  creditId: string;
  debtId: string;
  amountCents: number;
}

export type ItemState = "PAID" | "PARTIAL" | "UNPAID";

export interface DebtState {
  id: string;
  dueDate: string;
  amountCents: number;
  paidCents: number;
  outstandingCents: number;
  state: ItemState;
  /** Outstanding and past its due date (today > dueDate). */
  overdue: boolean;
}

export interface AccountResult {
  debts: DebtState[];
  allocations: Allocation[];
  calledCents: number;
  creditedCents: number;
  /** Σ outstanding (≥ 0). */
  outstandingCents: number;
  /** Outstanding past due. */
  overdueCents: number;
  /** Credit not used by any call yet (≥ 0). */
  advanceCents: number;
  /** called − credited: positive = owes, negative = in credit. */
  balanceCents: number;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function assertCents(n: number, what: string) {
  if (!Number.isSafeInteger(n)) throw new RangeError(`${what} is not an amount of centimes: ${n}`);
}

/** Settles `debts` (positive amounts) with `credits` (positive amounts), oldest debt first. `today`: yyyy-MM-dd. */
export function settleAccount(debts: readonly DebtInput[], credits: readonly CreditInput[], today: string): AccountResult {
  const ds = debts.map((d, i) => ({ d, i }));
  for (const { d } of ds) {
    assertCents(d.amountCents, "debt");
    if (d.amountCents <= 0) throw new RangeError(`a debt is positive: ${d.amountCents}`);
  }
  for (const c of credits) {
    assertCents(c.amountCents, "credit");
    if (c.amountCents <= 0) throw new RangeError(`a credit is positive: ${c.amountCents}`);
  }
  ds.sort((a, b) => cmp(a.d.dueDate, b.d.dueDate) || cmp(a.d.issueDate, b.d.issueDate) || a.i - b.i);
  const cs = credits.map((c, i) => ({ c, i, left: c.amountCents })).sort((a, b) => cmp(a.c.date, b.c.date) || a.i - b.i);
  const allocations: Allocation[] = [];
  let ci = 0;
  const states: DebtState[] = [];
  for (const { d } of ds) {
    let due = d.amountCents;
    while (due > 0 && ci < cs.length) {
      const c = cs[ci];
      const take = Math.min(due, c.left);
      if (take > 0) {
        allocations.push({ creditId: c.c.id, debtId: d.id, amountCents: take });
        due -= take;
        c.left -= take;
      }
      if (c.left === 0) ci += 1;
    }
    const paid = d.amountCents - due;
    states.push({
      id: d.id,
      dueDate: d.dueDate,
      amountCents: d.amountCents,
      paidCents: paid,
      outstandingCents: due,
      state: due === 0 ? "PAID" : paid > 0 ? "PARTIAL" : "UNPAID",
      overdue: due > 0 && today > d.dueDate,
    });
  }
  const calledCents = debts.reduce((s, d) => s + d.amountCents, 0);
  const creditedCents = credits.reduce((s, c) => s + c.amountCents, 0);
  const outstandingCents = states.reduce((s, d) => s + d.outstandingCents, 0);
  const overdueCents = states.reduce((s, d) => s + (d.overdue ? d.outstandingCents : 0), 0);
  const advanceCents = cs.reduce((s, c) => s + c.left, 0);
  // Back to the order given.
  const order = new Map(debts.map((d, i) => [d.id, i]));
  states.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  return { debts: states, allocations, calledCents, creditedCents, outstandingCents, overdueCents, advanceCents, balanceCents: calledCents - creditedCents };
}

export interface OwnerItemInput {
  id: string;
  lotId: string;
  callId: string;
  dueDate: string;
  issueDate: string;
  amountCents: number;
}

export interface OwnerPaymentInput {
  id: string;
  receivedOn: string;
  amountCents: number;
  cancelled: boolean;
}

/**
 * An owner's account from their call items (any sign: a negative item is a credit at its issue date; a zero item is
 * ignored) and payments (cancelled ones ignored). Also the outstanding per lot (the lot's balance for this owner).
 */
export function ownerAccount(items: readonly OwnerItemInput[], payments: readonly OwnerPaymentInput[], today: string): AccountResult & { byLot: Map<string, { outstandingCents: number; overdueCents: number }> } {
  const debts: DebtInput[] = [];
  const credits: CreditInput[] = [];
  for (const it of items) {
    assertCents(it.amountCents, "item");
    if (it.amountCents > 0) debts.push({ id: it.id, dueDate: it.dueDate, issueDate: it.issueDate, amountCents: it.amountCents });
    else if (it.amountCents < 0) credits.push({ id: `item:${it.id}`, date: it.issueDate, amountCents: -it.amountCents });
  }
  for (const p of payments) if (!p.cancelled) credits.push({ id: p.id, date: p.receivedOn, amountCents: p.amountCents });
  const r = settleAccount(debts, credits, today);
  const lotOf = new Map(items.map((i) => [i.id, i.lotId]));
  const byLot = new Map<string, { outstandingCents: number; overdueCents: number }>();
  for (const it of items) if (!byLot.has(it.lotId)) byLot.set(it.lotId, { outstandingCents: 0, overdueCents: 0 });
  for (const d of r.debts) {
    const b = byLot.get(lotOf.get(d.id)!)!;
    b.outstandingCents += d.outstandingCents;
    if (d.overdue) b.overdueCents += d.outstandingCents;
  }
  // Negative items count as credits, not as « called »: calledCents stays the sum of the positive items.
  return { ...r, byLot };
}

/** Collection rate in basis points: settled ÷ called among the items already due (10 000 when nothing is due yet). */
export function collectionRateBps(dueCalledCents: number, dueOutstandingCents: number): number {
  if (dueCalledCents <= 0) return 10_000;
  const settled = Math.max(dueCalledCents - dueOutstandingCents, 0);
  return Math.floor((settled * 10_000) / dueCalledCents);
}
