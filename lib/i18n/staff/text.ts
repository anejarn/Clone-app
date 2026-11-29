import type { StaffLocale } from ".";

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
