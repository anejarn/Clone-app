import { formatDate, formatDateTime, formatMad, formatPrice } from "@/lib/format";
import { ltr } from "../bidi";
import { OWNER_LOCALE_INFO, OWNER_LOCALES, type OwnerLocale } from "../owner";
import { ar } from "./ar";
import { en } from "./en";
import { fr } from "./fr";

/**
 * The team back-office's languages (« Avant la mise en ligne »: team interface in French, Arabic — right to left —
 * and English), on the owner portal's mechanism: typed catalogs (French is the source, ar.ts and en.ts have exactly
 * its keys: StaffMessages makes a missing key a type error, tests/unit/staff-i18n.test.ts checks it too), the same
 * three languages and the same bidi helpers (lib/i18n/bidi.ts). The choice is stored on the member
 * (users.interfaceLocale, French by default), set from the language switch of the back-office's frame.
 * Free-text data (listing names, notes, messages) is never translated. Arabic: « à relire par un arabophone ».
 */

export const STAFF_LOCALES = OWNER_LOCALES;
export type StaffLocale = OwnerLocale;
export const DEFAULT_STAFF_LOCALE: StaffLocale = "fr";
export const STAFF_LOCALE_INFO = OWNER_LOCALE_INFO;

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };
export type StaffMessages = Widen<typeof fr>;

const CATALOGS: Record<StaffLocale, StaffMessages> = { fr, ar, en };

export function isStaffLocale(v: unknown): v is StaffLocale {
  return typeof v === "string" && (STAFF_LOCALES as readonly string[]).includes(v);
}

/** The member's stored language, French when unknown. */
export function staffLocale(v: unknown): StaffLocale {
  return isStaffLocale(v) ? v : DEFAULT_STAFF_LOCALE;
}

export function staffMessages(locale: StaffLocale | undefined): StaffMessages {
  return CATALOGS[locale ?? DEFAULT_STAFF_LOCALE] ?? CATALOGS[DEFAULT_STAFF_LOCALE];
}

/** « 24/11/2026 » (JJ/MM/AAAA in every language), isolated left to right in Arabic. Dates are UTC midnights. */
export function staffDate(day: Date, locale: StaffLocale): string {
  return ltr(formatDate(day), locale);
}

/** « 18/10/2026 à 14:05 », « 18/10/2026 at 14:05 », Marrakech time. */
export function staffDateTime(instant: Date, locale: StaffLocale): string {
  if (locale === "fr") return formatDateTime(instant);
  const [date, time] = formatDateTime(instant).split(" à ");
  return locale === "en" ? `${date} at ${time}` : `${ltr(date, locale)} ${ltr(time, locale)}`;
}

/** An amount in centimes: « 1 250,50 MAD » (French, Arabic: isolated), « MAD 1,250.50 » (English); no « ,00 ». */
export function staffMad(cents: number, locale: StaffLocale): string {
  if (locale === "fr") return formatMad(cents);
  if (locale === "ar") return ltr(formatMad(cents), locale);
  const abs = Math.abs(cents);
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const rest = abs % 100;
  return `${cents < 0 ? "-" : ""}MAD ${whole}${rest ? `.${String(rest).padStart(2, "0")}` : ""}`;
}

/** An amount in whole dirhams (rounded): « 1 251 MAD » as formatPrice, « MAD 1,251 » in English, isolated in Arabic. */
export function staffPrice(cents: number, locale: StaffLocale): string {
  if (locale === "fr") return formatPrice(cents);
  if (locale === "ar") return ltr(formatPrice(cents), locale);
  return staffMad(Math.round(cents / 100) * 100, locale);
}

/** « novembre 2026 », « November 2026 », « نونبر 2026 » (Latin digits). */
export function staffMonth(day: Date, locale: StaffLocale): string {
  return new Intl.DateTimeFormat(STAFF_LOCALE_INFO[locale].intl, { month: "long", year: "numeric", timeZone: "UTC", numberingSystem: "latn" }).format(day);
}

export { fill, plural } from "./text";

/** A French-formatted number (« 20,5 % », « 4,92 ») for the member: decimal point in English, isolated in Arabic. */
export function staffNumber(frenchText: string, locale: StaffLocale): string {
  if (locale === "en") return frenchText.replace(/(\d),(\d)/g, "$1.$2").replace(/\s%/g, "%").replace(/(\d)[   ](\d{3})/g, "$1,$2");
  return ltr(frenchText, locale);
}
