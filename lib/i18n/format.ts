import { formatDate, formatDateRange, formatDay, formatMad, formatPrice, formatRating } from "@/lib/format";
import { LRI, PDI } from "./bidi";
import { LOCALE_INFO, type GuestLocale } from "./locales";

/**
 * Dates, numbers and prices for guests, in each language's own format (French keeps lib/format.ts to the character:
 * « 24/11/2026 », « 1 392 MAD »). Digits are always Latin; in Arabic every date and amount is isolated left to right
 * (LRI … PDI) so the surrounding right-to-left text never reorders it. Dates are UTC midnights unless said otherwise.
 * Pure: used by server pages and client components alike.
 */

const MARKS = /[‎‏؜]/g;
const cache = new Map<string, Intl.DateTimeFormat | Intl.NumberFormat>();

function dtf(locale: GuestLocale, name: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `d:${locale}:${name}`;
  let f = cache.get(key) as Intl.DateTimeFormat | undefined;
  if (!f) {
    f = new Intl.DateTimeFormat(LOCALE_INFO[locale].intl, { timeZone: "UTC", numberingSystem: "latn", calendar: "gregory", ...options });
    cache.set(key, f);
  }
  return f;
}

function nf(locale: GuestLocale, name: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `n:${locale}:${name}`;
  let f = cache.get(key) as Intl.NumberFormat | undefined;
  if (!f) {
    f = new Intl.NumberFormat(LOCALE_INFO[locale].intl, { numberingSystem: "latn", useGrouping: "always", ...options });
    cache.set(key, f);
  }
  return f;
}

/** `text` as an isolated left-to-right run in a right-to-left language; unchanged otherwise. */
export function isolate(text: string, locale: GuestLocale): string {
  return LOCALE_INFO[locale].dir === "rtl" ? `${LRI}${text.replace(MARKS, "")}${PDI}` : text;
}

/** « 24/11/2026 » (fr, es, en, it, ar), « 24-11-2026 » (nl), « 24.11.2026 » (de). */
export function guestDate(day: Date, locale: GuestLocale): string {
  if (locale === "fr") return formatDate(day);
  return isolate(dtf(locale, "date", { day: "2-digit", month: "2-digit", year: "numeric" }).format(day), locale);
}

/** "2026-11-24" → guestDate. */
export function guestIsoDate(iso: string, locale: GuestLocale): string {
  return guestDate(new Date(`${iso.slice(0, 10)}T00:00:00Z`), locale);
}

/** « 24 nov. », « 24 Nov », « 24. Nov. », « 24 نونبر ». */
export function guestDay(day: Date, locale: GuestLocale): string {
  if (locale === "fr") return formatDay(day);
  return dtf(locale, "day", { day: "numeric", month: "short" }).format(day).replace(MARKS, "");
}

/** « 8–10 janv. » within a month, « 30 oct. – 1 nov. » across months, in the language's order. */
export function guestDateRange(start: Date, end: Date, locale: GuestLocale): string {
  if (locale === "fr") return formatDateRange(start, end);
  return dtf(locale, "day", { day: "numeric", month: "short" }).formatRange(start, end).replace(MARKS, "").replace(/ /g, " ");
}

/** « novembre 2026 », « November 2026 », « نونبر 2026 ». */
export function guestMonth(day: Date, locale: GuestLocale): string {
  return dtf(locale, "month", { month: "long", year: "numeric" }).format(day).replace(MARKS, "");
}

/** « mardi 24 novembre 2026 »: a day read aloud (calendar cells). */
export function guestLongDay(day: Date, locale: GuestLocale): string {
  return dtf(locale, "long", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(day).replace(MARKS, "");
}

/** Monday-first short weekday names: « lun. », « Mon », « Mo », « الاثنين ». */
export function guestWeekdays(locale: GuestLocale): string[] {
  const f = dtf(locale, "weekday", { weekday: "short" });
  // 2024-01-01 is a Monday.
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2024, 0, 1 + i))).replace(MARKS, ""));
}

/** An instant in Marrakech time: « 18/10/2026 14:05 » in the language's date format, 24-hour clock. */
export function guestDateTime(instant: Date, locale: GuestLocale): { date: string; time: string } {
  const f = dtf(locale, "instant", { timeZone: "Africa/Casablanca", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(instant).map((x) => [x.type, x.value]));
  const ymd = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day)));
  return { date: guestDate(ymd, locale), time: isolate(`${p.hour}:${p.minute}`, locale) };
}

/** A plain number: « 1 392 », « 1,392 », « 1.392 ». */
export function guestNumber(n: number, locale: GuestLocale): string {
  return nf(locale, "int", { maximumFractionDigits: 0 }).format(n).replace(MARKS, "");
}

/** A rating: « 4,92 » or « 4.92 », at least one decimal. */
export function guestRating(rating: number, locale: GuestLocale): string {
  if (locale === "fr") return formatRating(rating);
  return nf(locale, "rating", { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(rating).replace(MARKS, "");
}

function mad(amount: number, locale: GuestLocale, name: string, options: Intl.NumberFormatOptions): string {
  const text = nf(locale, name, { style: "currency", currency: "MAD", currencyDisplay: "code", ...options })
    .format(amount)
    .replace(MARKS, "")
    .trim();
  return isolate(text, locale);
}

/**
 * An amount in centimes of dirham as whole dirhams, halves rounded away from zero like formatPrice:
 * « 1 392 MAD » (fr), « MAD 1,392 » (en), « 1.392 MAD » (es, it, de, ar), « MAD 1.392 » (nl).
 */
export function guestPrice(centimes: number, locale: GuestLocale): string {
  if (locale === "fr") return formatPrice(centimes);
  const dirhams = Math.round(Math.abs(centimes) / 100);
  return mad(centimes < 0 && dirhams > 0 ? -dirhams : dirhams, locale, "price", { maximumFractionDigits: 0, minimumFractionDigits: 0 });
}

/** The whole dirhams alone, for the calendar's cells: « 1 200 », « 1,200 », « 1.200 ». */
export function guestPriceNumber(centimes: number, locale: GuestLocale): string {
  const dirhams = Math.round(Math.abs(centimes) / 100);
  if (locale === "fr") return formatPrice(centimes).replace(/ MAD$/, "");
  return nf(locale, "int", { maximumFractionDigits: 0 }).format(dirhams).replace(MARKS, "");
}

/** An amount to the centime, no « ,00 »: « 1 250,50 MAD » (fr), « MAD 1,250.50 » (en), « 1.250,50 MAD » (de). */
export function guestMad(centimes: number, locale: GuestLocale): string {
  if (locale === "fr") return formatMad(centimes);
  if (!Number.isSafeInteger(centimes)) throw new RangeError(`not an amount of centimes: ${centimes}`);
  const whole = centimes % 100 === 0;
  return mad(centimes / 100, locale, whole ? "mad0" : "mad2", whole ? { maximumFractionDigits: 0, minimumFractionDigits: 0 } : { maximumFractionDigits: 2, minimumFractionDigits: 2 });
}

/** A plural's forms: `one` and `other` always; Arabic also has `zero`, `two`, `few` and `many`. */
export interface Plural {
  zero?: string;
  one: string;
  two?: string;
  few?: string;
  many?: string;
  other: string;
}

const rules = new Map<GuestLocale, Intl.PluralRules>();

/**
 * The form of `forms` for `n` in `locale` (CLDR plural rules), with {n} replaced by the number: plural({ one:
 * "{n} nuit", other: "{n} nuits" }, 3, "fr") → « 3 nuits ». A category the catalog doesn't have falls back to `other`.
 */
export function plural(forms: Plural, n: number, locale: GuestLocale, vars: Record<string, string | number> = {}): string {
  let r = rules.get(locale);
  if (!r) {
    r = new Intl.PluralRules(LOCALE_INFO[locale].intl);
    rules.set(locale, r);
  }
  // French and the other Romance languages have a « many » category for millions only: read as « other ».
  const category = r.select(n) as keyof Plural;
  const template = forms[category] ?? forms.other;
  return fill(template, { n: guestNumber(n, locale), ...vars });
}

/** "Du {from} au {to}" + { from, to }; an unknown placeholder stays as it is. */
export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** 900 → « 15:00 » (24-hour clock in every language), isolated in Arabic. */
export function guestTime(minutes: number, locale: GuestLocale): string {
  return isolate(`${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`, locale);
}
