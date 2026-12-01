import { describe, expect, it } from "vitest";
import { COOWNER_LOCALE_INFO, COOWNER_LOCALES, coownerDateTime, coownerMessages, negotiateCoownerLocale, percentText } from "@/lib/i18n/coowner";
import { LRI, PDI } from "@/lib/i18n/bidi";
import { staffMessages, STAFF_LOCALES } from "@/lib/i18n/staff";

/** The copropriétaires' portal languages (V2-5): French, Arabic (right to left), English, Spanish, with the same keys. */

function entries(o: unknown, prefix = ""): [string, string][] {
  if (typeof o === "string") return [[prefix, o]];
  return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => entries(v, prefix ? `${prefix}.${k}` : k));
}
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("copropriétaires' catalogs", () => {
  it("every language has exactly the French keys and placeholders, none empty; Arabic right to left", () => {
    const ref = new Map(entries(coownerMessages("fr")));
    expect(COOWNER_LOCALES).toEqual(["fr", "ar", "en", "es"]);
    for (const l of COOWNER_LOCALES) {
      const cat = entries(coownerMessages(l));
      expect(cat.map(([k]) => k).sort(), l).toEqual([...ref.keys()].sort());
      for (const [k, v] of cat) {
        expect(v.trim(), `${l}:${k}`).not.toBe("");
        expect(placeholders(v), `${l}:${k}`).toEqual(placeholders(ref.get(k)!));
      }
    }
    expect(COOWNER_LOCALE_INFO.ar.dir).toBe("rtl");
    expect(/[؀-ۿ]/.test(coownerMessages("ar").assemblies.vote)).toBe(true);
  });

  it("names no organization", () => {
    for (const l of COOWNER_LOCALES) expect(JSON.stringify(coownerMessages(l))).not.toMatch(/Sigma/);
    for (const l of STAFF_LOCALES) expect(JSON.stringify(staffMessages(l).syndic)).not.toMatch(/Sigma/);
  });

  it("the staff syndic catalog has the French placeholders in every language", () => {
    const ref = new Map(entries(staffMessages("fr").syndic));
    for (const l of STAFF_LOCALES) for (const [k, v] of entries(staffMessages(l).syndic)) expect(placeholders(v), `${l}:${k}`).toEqual(placeholders(ref.get(k)!));
  });

  it("negotiates the cookie's language, then the browser's, then French; formats percentages and times", () => {
    expect(negotiateCoownerLocale({ cookie: "ar" })).toBe("ar");
    expect(negotiateCoownerLocale({ acceptLanguage: "es-ES,fr;q=0.8" })).toBe("es");
    expect(negotiateCoownerLocale({ acceptLanguage: "de-DE" })).toBe("fr");
    expect(percentText(6667, "fr")).toBe("66,67 %");
    expect(percentText(5000, "en")).toBe("50%");
    const d = new Date("2027-01-15T17:30:00Z");
    expect(coownerDateTime(d, "fr")).toMatch(/^15\/01\/2027 1[78]:30$/);
    expect(coownerDateTime(d, "ar").startsWith(LRI) && coownerDateTime(d, "ar").endsWith(PDI)).toBe(true);
  });
});
