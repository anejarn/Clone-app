import { slugify } from "@/lib/search/params";
import { MARKET_BOUNDS, type MarketObservationInput } from "./types";

/**
 * CSV import of market observations (V2-4), pure. One header line, then one line per comparable home and night.
 * Columns (any order, case and accents ignored; French or English names):
 *   quartier | neighbourhood    — required: Hivernage, Guéliz… (slugified: « Guéliz » → gueliz)
 *   chambres | bedrooms         — required: 0 (studio) … 50
 *   date | night                — required: yyyy-mm-dd or dd/mm/yyyy
 *   prix | price                — required: the night's price in MAD (« 1 250 », « 1250,50 »)
 *   occupe | occupied | booked  — required: 1 / 0, oui / non, yes / no, true / false
 *   ref | id | annonce          — optional: the comparable's identifier (stable between files)
 * Separator: comma, semicolon or tab (the header's). Quoted fields (« "1 250,00" ») are allowed. Without a ref, a
 * line's identity is its neighbourhood, bedrooms and rank among the same neighbourhood, bedrooms and night in the file:
 * importing the same file again replaces its rows instead of adding them.
 */

export const MAX_CSV_LINES = 20_000;
export const MAX_CSV_BYTES = 2 * 1024 * 1024;

const COLUMNS: Record<keyof MarketObservationInput, readonly string[]> = {
  neighbourhood: ["quartier", "neighbourhood", "neighborhood", "district"],
  bedrooms: ["chambres", "bedrooms", "chambre"],
  date: ["date", "night", "nuit"],
  priceCents: ["prix", "price", "prix-mad", "price-mad"],
  occupied: ["occupe", "occupied", "booked", "reserve"],
  ref: ["ref", "id", "annonce", "listing", "reference"],
};

export interface CsvLineError {
  /** 1-based line number in the file (the header is line 1). */
  line: number;
  /** The column at fault, or "line" for the whole line. */
  field: keyof MarketObservationInput | "line";
  code: "MISSING" | "INVALID";
}

export type CsvParseResult =
  | { ok: true; rows: MarketObservationInput[]; errors: CsvLineError[] }
  | { ok: false; code: "EMPTY" | "HEADER" | "TOO_LARGE"; missing?: string[] };

/** Splits one CSV line on `sep`, honouring double quotes ("" inside quotes is a quote). */
export function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** "1 250,50" / "1250.5" / "1,250.50" → centimes; null when not an amount. */
export function parsePrice(raw: string): number | null {
  let s = raw.replace(/[\s  ]|MAD|DH|dhs?/gi, "");
  if (!s) return null;
  // Both separators: the last one is the decimal one.
  if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else s = s.replace(",", ".");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return null;
  const [w, f = ""] = s.split(".");
  return Number(w) * 100 + Number(f.padEnd(2, "0"));
}

/** yyyy-mm-dd or dd/mm/yyyy (also dd-mm-yyyy, dd.mm.yyyy) → yyyy-mm-dd, a real calendar day; null otherwise. */
export function parseDay(raw: string): string | null {
  let y: number, m: number, d: number;
  let r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (r) [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else {
    r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(raw);
    if (!r) return null;
    [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3])];
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

const TRUE = new Set(["1", "oui", "yes", "true", "vrai", "o", "y", "x"]);
const FALSE = new Set(["0", "non", "no", "false", "faux", "n", ""]);

export function parseOccupied(raw: string): boolean | null {
  const v = slugify(raw);
  if (TRUE.has(v)) return true;
  if (FALSE.has(v)) return false;
  return null;
}

/** Parses a CSV file's text. Lines with an error are left out and reported; the others are returned. */
export function parseMarketCsv(text: string): CsvParseResult {
  if (text.length > MAX_CSV_BYTES) return { ok: false, code: "TOO_LARGE" };
  const lines = text.replace(/^﻿/, "").split(/\r\n|\n|\r/);
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (lines.length < 2) return { ok: false, code: "EMPTY" };
  if (lines.length - 1 > MAX_CSV_LINES) return { ok: false, code: "TOO_LARGE" };
  const header = lines[0];
  const sep = [";", "\t", ","].map((s) => [s, header.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const names = splitCsvLine(header, sep).map((h) => slugify(h));
  const index = {} as Record<keyof MarketObservationInput, number>;
  const missing: string[] = [];
  for (const [key, aliases] of Object.entries(COLUMNS) as [keyof MarketObservationInput, readonly string[]][]) {
    const i = names.findIndex((n) => aliases.includes(n));
    index[key] = i;
    if (i < 0 && key !== "ref") missing.push(aliases[0]);
  }
  if (missing.length) return { ok: false, code: "HEADER", missing };

  const rows: MarketObservationInput[] = [];
  const errors: CsvLineError[] = [];
  const rank = new Map<string, number>();
  for (let n = 1; n < lines.length; n++) {
    const line = n + 1;
    if (!lines[n].trim()) continue;
    const cells = splitCsvLine(lines[n], sep);
    const cell = (k: keyof MarketObservationInput) => (index[k] >= 0 ? (cells[index[k]] ?? "") : "");
    const err = (field: CsvLineError["field"], code: CsvLineError["code"]) => errors.push({ line, field, code });

    const neighbourhood = slugify(cell("neighbourhood"));
    if (!neighbourhood) {
      err("neighbourhood", "MISSING");
      continue;
    }
    if (neighbourhood.length > MARKET_BOUNDS.neighbourhood[1]) {
      err("neighbourhood", "INVALID");
      continue;
    }
    const b = cell("bedrooms");
    if (!/^\d{1,2}$/.test(b) || Number(b) > MARKET_BOUNDS.bedrooms[1]) {
      err("bedrooms", b ? "INVALID" : "MISSING");
      continue;
    }
    const date = parseDay(cell("date"));
    if (!date) {
      err("date", cell("date") ? "INVALID" : "MISSING");
      continue;
    }
    const priceCents = parsePrice(cell("priceCents"));
    if (priceCents === null || priceCents < MARKET_BOUNDS.priceCents[0] || priceCents > MARKET_BOUNDS.priceCents[1]) {
      err("priceCents", cell("priceCents") ? "INVALID" : "MISSING");
      continue;
    }
    const occupied = parseOccupied(cell("occupied"));
    if (occupied === null) {
      err("occupied", "INVALID");
      continue;
    }
    let ref = cell("ref").slice(0, MARKET_BOUNDS.ref[1]);
    if (!ref) {
      const key = `${neighbourhood}|${b}|${date}`;
      const k = (rank.get(key) ?? 0) + 1;
      rank.set(key, k);
      ref = `${neighbourhood}-${Number(b)}-${k}`;
    }
    rows.push({ ref, neighbourhood, bedrooms: Number(b), date, priceCents, occupied });
  }
  // The same comparable and night twice in one file: the last line wins.
  const unique = new Map(rows.map((r) => [`${r.ref}|${r.date}`, r]));
  return { ok: true, rows: [...unique.values()], errors };
}
