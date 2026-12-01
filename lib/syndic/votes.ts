/**
 * Votes of an assemblée générale (V2-5), computed on the server from the votes cast. Pure.
 *
 * - A vote is cast per lot and resolution (once), weighted by the lot's tantièmes in the resolution's key (the general
 *   key by default); a lot without tantièmes in that key does not vote on it.
 * - Quorum (parameter of the assembly, basis points of the key's total tantièmes): the tantièmes of the lots that voted
 *   (for, against or abstention) reach quorumBps × total. Not reached: the resolution is not adopted (« quorum non
 *   atteint »), whatever the votes.
 * - Majorities (parameters of each resolution; every default is « à faire valider par un juriste », docs/SYNDIC.md):
 *   - SIMPLE: more tantièmes for than against among the votes cast (abstentions not counted);
 *   - ABSOLUTE: tantièmes for strictly more than thresholdBps of the key's total (5000 = more than half);
 *   - QUALIFIED: tantièmes for at least thresholdBps of the key's total;
 *   - DOUBLE: tantièmes for at least thresholdBps of the total AND copropriétaires for at least headcountBps of all the
 *     copropriétaires of the key (a copropriétaire counts for when the tantièmes they voted for exceed those they voted
 *     against, across their lots);
 *   - UNANIMITY: every tantième of the key for.
 * - Proxies (pouvoirs): a vote cast by the holder of a proxy is the vote of the lot whose copropriétaire gave it — it
 *   weighs the lot's tantièmes, counts in the quorum like any vote, and counts for the copropriétaire who gave the
 *   proxy in the headcount of a DOUBLE majority (ownerId = the giver, never the holder). The tally also says how many
 *   lots and tantièmes voted by proxy (for the procès-verbal). How many proxies one holder may hold is a parameter of
 *   the copropriété (« à faire valider par un juriste »), enforced when the proxy is given (proxyLimitReached).
 * Comparisons are done on integers (tantièmes × 10 000 against basis points × total): no rounding.
 */

export type Majority = "SIMPLE" | "ABSOLUTE" | "QUALIFIED" | "DOUBLE" | "UNANIMITY";
export type Choice = "FOR" | "AGAINST" | "ABSTAIN";

export interface VoteInput {
  lotId: string;
  ownerId: string;
  choice: Choice;
  weight: number;
  /** Cast by the holder of a proxy (pouvoir) given by ownerId. */
  byProxy?: boolean;
}

export interface TallyInput {
  majority: Majority;
  thresholdBps?: number | null;
  headcountBps?: number | null;
  quorumBps: number;
  /** The key's total tantièmes (its declared total). */
  totalWeight: number;
  /** Distinct copropriétaires holding at least one lot with tantièmes in the key. */
  totalOwners: number;
  votes: readonly VoteInput[];
}

export interface TallyResult {
  forWeight: number;
  againstWeight: number;
  abstainWeight: number;
  votedWeight: number;
  totalWeight: number;
  lotsVoted: number;
  /** Of the lots that voted, those represented by a proxy, and their tantièmes (absent from results frozen before proxies existed). */
  proxyLots: number;
  proxyWeight: number;
  forOwners: number;
  totalOwners: number;
  quorumBps: number;
  quorumReached: boolean;
  majority: Majority;
  thresholdBps: number | null;
  headcountBps: number | null;
  adopted: boolean;
  /** Why: ADOPTED, NO_QUORUM, MAJORITY_NOT_REACHED, HEADCOUNT_NOT_REACHED. */
  reason: "ADOPTED" | "NO_QUORUM" | "MAJORITY_NOT_REACHED" | "HEADCOUNT_NOT_REACHED";
}

function bps(v: number | null | undefined, what: string): number {
  if (v === null || v === undefined || !Number.isSafeInteger(v) || v < 1 || v > 10_000) throw new RangeError(`${what} must be 1..10000 basis points: ${v}`);
  return v;
}

export function tally(input: TallyInput): TallyResult {
  const { majority, totalWeight, totalOwners, votes } = input;
  if (!Number.isSafeInteger(totalWeight) || totalWeight <= 0) throw new RangeError(`invalid total weight: ${totalWeight}`);
  if (!Number.isSafeInteger(input.quorumBps) || input.quorumBps < 0 || input.quorumBps > 10_000) throw new RangeError(`invalid quorum: ${input.quorumBps}`);
  const lots = new Set<string>();
  let forWeight = 0;
  let againstWeight = 0;
  let abstainWeight = 0;
  let proxyLots = 0;
  let proxyWeight = 0;
  const perOwner = new Map<string, number>();
  for (const v of votes) {
    if (lots.has(v.lotId)) throw new RangeError(`a lot votes once: ${v.lotId}`);
    lots.add(v.lotId);
    if (!Number.isSafeInteger(v.weight) || v.weight <= 0) throw new RangeError(`invalid weight: ${v.weight}`);
    if (v.choice === "FOR") forWeight += v.weight;
    else if (v.choice === "AGAINST") againstWeight += v.weight;
    else abstainWeight += v.weight;
    if (v.byProxy) {
      proxyLots += 1;
      proxyWeight += v.weight;
    }
    const signed = v.choice === "FOR" ? v.weight : v.choice === "AGAINST" ? -v.weight : 0;
    perOwner.set(v.ownerId, (perOwner.get(v.ownerId) ?? 0) + signed);
  }
  const votedWeight = forWeight + againstWeight + abstainWeight;
  if (votedWeight > totalWeight) throw new RangeError("more tantièmes voted than the key's total");
  const forOwners = [...perOwner.values()].filter((s) => s > 0).length;
  const quorumReached = votedWeight * 10_000 >= input.quorumBps * totalWeight;
  let threshold: number | null = null;
  let headcount: number | null = null;
  let majorityOk: boolean;
  let headcountOk = true;
  switch (majority) {
    case "SIMPLE":
      majorityOk = forWeight > againstWeight;
      break;
    case "ABSOLUTE":
      threshold = bps(input.thresholdBps, "threshold");
      majorityOk = forWeight * 10_000 > threshold * totalWeight;
      break;
    case "QUALIFIED":
      threshold = bps(input.thresholdBps, "threshold");
      majorityOk = forWeight * 10_000 >= threshold * totalWeight;
      break;
    case "DOUBLE":
      threshold = bps(input.thresholdBps, "threshold");
      headcount = bps(input.headcountBps, "headcount");
      if (!Number.isSafeInteger(totalOwners) || totalOwners <= 0) throw new RangeError(`invalid number of copropriétaires: ${totalOwners}`);
      majorityOk = forWeight * 10_000 >= threshold * totalWeight;
      headcountOk = forOwners * 10_000 >= headcount * totalOwners;
      break;
    case "UNANIMITY":
      majorityOk = forWeight === totalWeight;
      break;
    default:
      throw new RangeError(`unknown majority: ${String(majority)}`);
  }
  const reason = !quorumReached ? "NO_QUORUM" : !majorityOk ? "MAJORITY_NOT_REACHED" : !headcountOk ? "HEADCOUNT_NOT_REACHED" : "ADOPTED";
  return {
    forWeight,
    againstWeight,
    abstainWeight,
    votedWeight,
    totalWeight,
    lotsVoted: lots.size,
    proxyLots,
    proxyWeight,
    forOwners,
    totalOwners,
    quorumBps: input.quorumBps,
    quorumReached,
    majority,
    thresholdBps: threshold,
    headcountBps: headcount,
    adopted: reason === "ADOPTED",
    reason,
  };
}

/** Percentage text of basis points: 6667 → « 66,67 % » (French). */
export function bpsText(v: number): string {
  const s = (v / 100).toFixed(2).replace(/\.?0+$/, "").replace(".", ",");
  return `${s} %`;
}

export interface ProxyHolding {
  /** The copropriétaire who gave the proxy. */
  giverId: string;
  /** The holder: « o:<copropriétaire id> » or « n:<name> » (proxyHolderKey). */
  holderKey: string;
}

/** One key per holder: a copropriétaire by id, a named person by their name (trimmed, case and spaces ignored). */
export function proxyHolderKey(h: { holderId?: string | null; holderName?: string | null }): string {
  if (h.holderId) return `o:${h.holderId}`;
  return `n:${(h.holderName ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase("fr")}`;
}

/** How many copropriétaires gave their proxy to `holderKey` among the active proxies (several lots of one giver count once). */
export function proxiesHeld(active: readonly ProxyHolding[], holderKey: string): number {
  return new Set(active.filter((p) => p.holderKey === holderKey).map((p) => p.giverId)).size;
}

/**
 * Whether giving one more proxy (from `giverId`) to `holderKey` would exceed the copropriété's limit (maxPerHolder
 * givers per holder — a parameter « à faire valider par un juriste », never a legal value). A giver already counted
 * for this holder (another lot of theirs) doesn't count twice.
 */
export function proxyLimitReached(active: readonly ProxyHolding[], holderKey: string, giverId: string, maxPerHolder: number): boolean {
  if (!Number.isSafeInteger(maxPerHolder) || maxPerHolder < 1) throw new RangeError(`invalid proxy limit: ${maxPerHolder}`);
  const givers = new Set(active.filter((p) => p.holderKey === holderKey).map((p) => p.giverId));
  givers.add(giverId);
  return givers.size > maxPerHolder;
}
