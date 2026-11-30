import { madToEur } from "@/lib/finance/statement";
import { LOCALE_INFO, type GuestLocale } from "./locales";
import { LRI, PDI } from "./bidi";

/**
 * Indicative equivalents of a price in dirhams, for visitors who think in euros, pounds or dollars. Prices are set,
 * computed, charged and stored in MAD centimes only: these amounts are a display aid, always labelled « indicatif »,
 * and never enter a calculation. Pure.
 */

export const INDICATIVE_CURRENCIES = ["EUR", "GBP", "USD"] as const;
export type IndicativeCurrency = (typeof INDICATIVE_CURRENCIES)[number];
/** Millionths of dirham for one unit of the currency (10_800_000 = 10,80 MAD for 1 €). */
export type IndicativeRates = Record<IndicativeCurrency, number>;

/**
 * CONFIGURATION — INDICATIVE RATES, NOT A QUOTATION. Default rates used when the organization has not set its own:
 * round values close to the 2026 market, to be reviewed by the associés a few times a year. The organization's EUR
 * rate (Finances → Paramètres, organizations.statementEurRateMicros) replaces the EUR default as soon as it is set.
 */
export const DEFAULT_INDICATIVE_RATES_MICROS: IndicativeRates = {
  EUR: 10_800_000,
  GBP: 12_600_000,
  USD: 9_900_000,
};

/** The rates shown for an organization: its own EUR rate when set, the defaults otherwise. */
export function indicativeRates(org: { eurRateMicros?: number | null } = {}): IndicativeRates {
  const eur = org.eurRateMicros;
  return { ...DEFAULT_INDICATIVE_RATES_MICROS, ...(eur && Number.isSafeInteger(eur) && eur > 0 ? { EUR: eur } : {}) };
}

/** MAD centimes → cents of `currency` at `rates`, rounded half away from zero (same rule as the owner statements). */
export function convertMadCents(madCents: number, currency: IndicativeCurrency, rates: IndicativeRates): number {
  if (!Number.isSafeInteger(madCents)) throw new RangeError(`not an amount of centimes: ${madCents}`);
  return madToEur(madCents, rates[currency]);
}

/** A dirham amount in the three indicative currencies. */
export function indicativeAmounts(madCents: number, rates: IndicativeRates): Record<IndicativeCurrency, number> {
  return { EUR: convertMadCents(madCents, "EUR", rates), GBP: convertMadCents(madCents, "GBP", rates), USD: convertMadCents(madCents, "USD", rates) };
}

const SYMBOL: Record<IndicativeCurrency, string> = { EUR: "€", GBP: "£", USD: "$" };
const formatters = new Map<string, Intl.NumberFormat>();

/**
 * An indicative amount, rounded to the whole unit, in the language's number format with the plain symbol:
 * « 1 250 € » (French), « €1,250 » (English), « 1.250 € » (German), « € 1.250 » (Dutch). Isolated left to right in
 * Arabic, with Latin digits.
 */
export function formatIndicative(cents: number, currency: IndicativeCurrency, locale: GuestLocale): string {
  if (!Number.isSafeInteger(cents)) throw new RangeError(`not an amount of cents: ${cents}`);
  const key = `${locale}:${currency}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat(LOCALE_INFO[locale].intl, { style: "currency", currency, maximumFractionDigits: 0, minimumFractionDigits: 0, numberingSystem: "latn", useGrouping: "always" });
    formatters.set(key, f);
  }
  const whole = Math.sign(cents) * Math.round(Math.abs(cents) / 100);
  const text = f
    .formatToParts(whole)
    .map((p) => (p.type === "currency" ? SYMBOL[currency] : p.value))
    .join("")
    .replace(/[‎‏؜]/g, "")
    .trim();
  return LOCALE_INFO[locale].dir === "rtl" ? `${LRI}${text}${PDI}` : text;
}

/** « 1 250 € · 1 070 £ · 1 365 $ »: the three equivalents of a dirham amount, in the language's format. */
export function indicativeLine(madCents: number, rates: IndicativeRates, locale: GuestLocale): string {
  const a = indicativeAmounts(madCents, rates);
  return INDICATIVE_CURRENCIES.map((c) => formatIndicative(a[c], c, locale)).join(" · ");
}
