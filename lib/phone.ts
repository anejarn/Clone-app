/**
 * Phone numbers to E.164 ("+212612345678"), pure: one form for wa.me links, threading a guest's messages and
 * recognising a guest (lib/secrets/messaging.ts), whatever way the number was typed.
 * - "+33 6 12 34 56 78", "0033 6 12 34 56 78", "+33 (0)6 12 34 56 78" → "+33612345678" ("00" is the international
 *   prefix; a "(0)" trunk prefix after the country code is dropped);
 * - a national number with a single leading 0 ("06 12 34 56 78", "07…", "05…") gets the default country code:
 *   DEFAULT_PHONE_COUNTRY_CODE (212, Morocco: Sigma's market) unless the caller passes another one;
 * - digits without a prefix are taken as already international ("212612345678");
 * - null when it can't be a phone number (E.164: 8 to 15 digits, not starting with 0).
 */

export const DEFAULT_PHONE_COUNTRY_CODE = "212";

export function toE164(phone: string | null | undefined, defaultCountryCode: string = DEFAULT_PHONE_COUNTRY_CODE): string | null {
  if (!phone) return null;
  let d = phone.replace(/\(0\)/g, "").replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (/^0[1-9]/.test(d)) d = `${defaultCountryCode.replace(/\D/g, "")}${d.slice(1)}`;
  d = d.replace(/\D/g, "");
  return /^[1-9]\d{7,14}$/.test(d) ? `+${d}` : null;
}
