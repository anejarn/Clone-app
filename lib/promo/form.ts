import { dirhamsToCentimes, percentToBps } from "@/lib/money";
import { normalizeCode, type PromoKind } from "./rules";

/** The staff's promo code form (V2-3), pure: typed text to the values stored. */

export interface PromoInput {
  code: string;
  kind: PromoKind;
  percentBps: number | null;
  amountCents: number | null;
  validFrom: string | null;
  validUntil: string | null;
  minNights: number;
  maxUses: number | null;
  oncePerGuest: boolean;
  allListings: boolean;
  listingIds: string[];
  active: boolean;
  note: string;
}

export type PromoField = "code" | "value" | "validFrom" | "validUntil" | "minNights" | "maxUses" | "listings" | "note";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (s: string) => DAY_RE.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

export function parsePromoForm(get: (k: string) => string, getAll: (k: string) => string[]): { ok: true; input: PromoInput } | { ok: false; fields: PromoField[] } {
  const bad: PromoField[] = [];
  const code = normalizeCode(get("code"));
  if (!code) bad.push("code");
  const kind: PromoKind = get("kind") === "FIXED" ? "FIXED" : "PERCENT";
  let percentBps: number | null = null;
  let amountCents: number | null = null;
  if (kind === "PERCENT") {
    percentBps = percentToBps(get("value"));
    if (percentBps === null || percentBps < 1 || percentBps > 10_000) bad.push("value");
  } else {
    amountCents = dirhamsToCentimes(get("value"));
    if (amountCents === null || amountCents < 100 || amountCents > 100_000_000) bad.push("value");
  }
  const from = get("validFrom").trim();
  const until = get("validUntil").trim();
  if (from && !realDay(from)) bad.push("validFrom");
  if (until && !realDay(until)) bad.push("validUntil");
  if (from && until && realDay(from) && realDay(until) && from > until) bad.push("validUntil");
  const minRaw = get("minNights").trim() || "1";
  const minNights = /^\d{1,3}$/.test(minRaw) ? Number(minRaw) : NaN;
  if (!(minNights >= 1 && minNights <= 365)) bad.push("minNights");
  const maxRaw = get("maxUses").trim();
  const maxUses = maxRaw ? (/^\d{1,7}$/.test(maxRaw) ? Number(maxRaw) : NaN) : null;
  if (maxUses !== null && !(maxUses >= 1 && maxUses <= 1_000_000)) bad.push("maxUses");
  const allListings = get("scope") !== "SOME";
  const listingIds = allListings ? [] : [...new Set(getAll("listingIds").filter((x) => /^[A-Za-z0-9_-]{1,64}$/.test(x)))];
  if (!allListings && listingIds.length === 0) bad.push("listings");
  const note = get("note").trim();
  if (note.length > 500) bad.push("note");
  if (bad.length) return { ok: false, fields: bad };
  return {
    ok: true,
    input: { code: code!, kind, percentBps, amountCents, validFrom: from || null, validUntil: until || null, minNights, maxUses, oncePerGuest: get("oncePerGuest") === "on", allListings, listingIds, active: get("active") === "on", note },
  };
}
