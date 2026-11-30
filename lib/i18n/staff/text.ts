import type { StaffLocale } from ".";
import { formatDate, formatDateTime, formatMad, formatPrice } from "@/lib/format";

/**
 * The back-office's text helpers without any catalog, for client components (they receive their texts as props from
 * the server page, so the browser never downloads the three catalogs). Pure.
 */

/** "Bonjour {name}" + { name: "Amine" } → "Bonjour Amine"; unknown placeholders stay as they are. */
export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/**
 * A count with its noun: `{ one: "{n} tâche", other: "{n} tâches" }`. French takes the singular for 0 and 1 (as
 * lib/format.ts pluralize), English and Arabic for 1 only; Arabic phrases avoid number agreement (« المهام: {n} »).
 */
export function plural(forms: { one: string; other: string }, n: number, locale: StaffLocale = "fr"): string {
  const one = locale === "fr" ? n <= 1 : n === 1;
  return (one ? forms.one : forms.other).replaceAll("{n}", String(n));
}

const INTL: Record<StaffLocale, string> = { fr: "fr-FR", ar: "ar-MA", en: "en-GB" };

/** `text` as an isolated left-to-right run in Arabic (dates, amounts, references); unchanged otherwise. */
export function isolate(text: string, locale: StaffLocale): string {
  return locale === "ar" ? `⁦${text}⁩` : text;
}

/** "Aujourd'hui · Lundi 19/10/2026", "Tomorrow · Tuesday 20/10/2026": the heading of a day of tasks (ISO days). */
export function dayHeadingText(iso: string, today: string, prefixes: { todayPrefix: string; tomorrowPrefix: string }, locale: StaffLocale): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const tomorrow = new Date(new Date(`${today}T00:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);
  const prefix = iso === today ? prefixes.todayPrefix : iso === tomorrow ? prefixes.tomorrowPrefix : "";
  const w = new Intl.DateTimeFormat(INTL[locale], { weekday: "long", timeZone: "UTC" }).format(d);
  return `${prefix}${w.charAt(0).toUpperCase()}${w.slice(1)} ${isolate(`${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`, locale)}`;
}

/** The Intl locale of a back-office language (« fr-FR », « ar-MA », « en-GB »), for client-side formatters. */
export function staffIntl(locale: StaffLocale): string {
  return INTL[locale];
}

/** « 24/11/2026 » in every language, isolated in Arabic (as staffDate, without the catalogs). */
export function dateText(day: Date, locale: StaffLocale): string {
  return isolate(formatDate(day), locale);
}

/** An amount in centimes: « 1 250,50 MAD » (French, Arabic: isolated), « MAD 1,250.50 » (English); no « ,00 ». */
export function madText(cents: number, locale: StaffLocale): string {
  if (locale === "fr") return formatMad(cents);
  if (locale === "ar") return isolate(formatMad(cents), locale);
  const abs = Math.abs(cents);
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const rest = abs % 100;
  return `${cents < 0 ? "-" : ""}MAD ${whole}${rest ? `.${String(rest).padStart(2, "0")}` : ""}`;
}

/** An amount in whole dirhams (rounded): « 1 251 MAD », « MAD 1,251 » in English, isolated in Arabic. */
export function priceText(cents: number, locale: StaffLocale): string {
  if (locale === "fr") return formatPrice(cents);
  if (locale === "ar") return isolate(formatPrice(cents), locale);
  return madText(Math.round(cents / 100) * 100, locale);
}

/** « 18/10/2026 à 14:05 », « 18/10/2026 at 14:05 », isolated in Arabic; Marrakech time (as staffDateTime). */
export function dateTimeText(instant: Date, locale: StaffLocale): string {
  if (locale === "fr") return formatDateTime(instant);
  const [date, time] = formatDateTime(instant).split(" à ");
  return locale === "en" ? `${date} at ${time}` : `${isolate(date, locale)} ${isolate(time, locale)}`;
}
