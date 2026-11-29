import { formatDate } from "@/lib/format";

/**
 * The period of the Sigma dashboard's indicators (Lot 8b), pure: no clock, no database. A period is a run of nights,
 * named by the local dates (Africa/Casablanca) of their evenings, from `from` to `to` both included: the night of
 * 31/10 is in October even though the guest leaves on 01/11. « Today » is given by the caller (todayInTimeZone with
 * Marrakech's time zone: JavaScript's time-zone data, never the database's).
 *
 * - « Ce mois-ci »: every night of the current month, the ones still ahead included (what is on the books);
 * - « Le mois dernier »: every night of the previous month;
 * - « 30 derniers jours »: the 30 nights ending with tonight's (today − 29 → today);
 * - « Depuis le 1er janvier »: 1 January → tonight;
 * - « Dates choisies »: `du` → `au` (yyyy-MM-dd, both included, at most MAX_PERIOD_DAYS nights). Invalid dates fall
 *   back to the current month, with a message.
 */

export const PERIOD_KEYS = ["mois", "mois-precedent", "30-jours", "annee", "personnalisee"] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];

export const PERIOD_LABEL: Record<PeriodKey, string> = {
  mois: "Ce mois-ci",
  "mois-precedent": "Le mois dernier",
  "30-jours": "Les 30 derniers jours",
  annee: "Depuis le 1er janvier",
  personnalisee: "Dates choisies",
};

/** The custom period's errors (French; the dashboard shows them in the member's language, lib/i18n/staff). */
export const PERIOD_ERRORS = {
  invalid: "Dates invalides : indiquez une date de début et une date de fin.",
  order: "La date de fin est avant la date de début.",
} as const;

/** Two years of nights at most for a custom period (a leap year included). */
export const MAX_PERIOD_DAYS = 731;
const DAY = 86_400_000;
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface DashboardPeriod {
  key: PeriodKey;
  /** First night (yyyy-MM-dd). */
  from: string;
  /** Last night, included (yyyy-MM-dd). */
  to: string;
  /** The day after the last night: the half-open window [from, end) of the nights. */
  end: string;
  /** Number of nights. */
  days: number;
  /** Why the custom dates were not used, or null. */
  error: string | null;
}

/** A real calendar date as yyyy-MM-dd (31/02 is not). */
export function isIsoDay(s: unknown): s is string {
  if (typeof s !== "string" || !ISO_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
}

/** Nights from `from` to `to`, both included (0 when to < from). */
export function daysBetween(from: string, to: string): number {
  return Math.max(0, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY) + 1);
}

function monthBounds(year: number, month0: number): { from: string; to: string } {
  const first = new Date(Date.UTC(year, month0, 1));
  const last = new Date(Date.UTC(year, month0 + 1, 0));
  return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) };
}

function make(key: PeriodKey, from: string, to: string, error: string | null = null): DashboardPeriod {
  return { key, from, to, end: addDays(to, 1), days: daysBetween(from, to), error };
}

const one = (v: unknown) => (Array.isArray(v) ? v[0] : v);

/** The period asked for in the page's query (periode, du, au), given today's local date (yyyy-MM-dd). */
export function resolvePeriod(query: { periode?: unknown; du?: unknown; au?: unknown }, today: string): DashboardPeriod {
  if (!isIsoDay(today)) throw new RangeError(`not a yyyy-MM-dd date: ${today}`);
  const y = Number(today.slice(0, 4));
  const m0 = Number(today.slice(5, 7)) - 1;
  const raw = one(query.periode);
  const key: PeriodKey = (PERIOD_KEYS as readonly unknown[]).includes(raw) ? (raw as PeriodKey) : "mois";
  const current = () => {
    const b = monthBounds(y, m0);
    return make("mois", b.from, b.to);
  };
  switch (key) {
    case "mois":
      return current();
    case "mois-precedent": {
      const b = monthBounds(y, m0 - 1);
      return make(key, b.from, b.to);
    }
    case "30-jours":
      return make(key, addDays(today, -29), today);
    case "annee":
      return make(key, `${today.slice(0, 4)}-01-01`, today);
    case "personnalisee": {
      const du = one(query.du);
      const au = one(query.au);
      if (!isIsoDay(du) || !isIsoDay(au)) return { ...current(), error: PERIOD_ERRORS.invalid };
      if (au < du) return { ...current(), error: PERIOD_ERRORS.order };
      if (daysBetween(du, au) > MAX_PERIOD_DAYS) return { ...current(), error: `Choisissez au plus ${MAX_PERIOD_DAYS} nuits.` };
      return make(key, du, au);
    }
  }
}

/** « du 01/10/2026 au 31/10/2026 ». */
export function periodText(p: Pick<DashboardPeriod, "from" | "to">): string {
  const d = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`));
  return p.from === p.to ? `le ${d(p.from)}` : `du ${d(p.from)} au ${d(p.to)}`;
}
