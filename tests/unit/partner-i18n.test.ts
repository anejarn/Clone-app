import { describe, expect, it } from "vitest";
import { negotiatePartnerLocale, PARTNER_LOCALE_INFO, PARTNER_LOCALES, partnerMessages } from "@/lib/i18n/partner";

/** The partner portal's languages (V2-2): French, Arabic (right to left), English, Spanish, with the same keys. */

function keys(o: unknown, prefix = ""): string[] {
  if (typeof o === "string") return [prefix];
  return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
}

describe("partner catalogs", () => {
  it("every language has exactly the French keys, no empty text except the optional note, Arabic right to left", () => {
    const ref = keys(partnerMessages("fr")).sort();
    expect(PARTNER_LOCALES).toEqual(["fr", "ar", "en", "es"]);
    for (const l of PARTNER_LOCALES) {
      const m = partnerMessages(l);
      expect(keys(m).sort(), l).toEqual(ref);
      for (const k of keys(m)) {
        const v = k.split(".").reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], m);
        if (k !== "security.note") expect(v, `${l}:${k}`).not.toBe("");
      }
    }
    expect(PARTNER_LOCALE_INFO.ar.dir).toBe("rtl");
    expect(/[؀-ۿ]/.test(partnerMessages("ar").requests.toAnswer)).toBe(true);
  });

  it("names no organization: {org} is a placeholder filled with the organization's name", () => {
    for (const l of PARTNER_LOCALES) expect(JSON.stringify(partnerMessages(l))).not.toMatch(/Sigma/);
    expect(partnerMessages("fr").requests.intro).toContain("{org}");
  });

  it("negotiates the cookie's language, then the browser's, then French", () => {
    expect(negotiatePartnerLocale({ cookie: "es" })).toBe("es");
    expect(negotiatePartnerLocale({ acceptLanguage: "ar-MA,fr;q=0.8" })).toBe("ar");
    expect(negotiatePartnerLocale({ acceptLanguage: "de-DE" })).toBe("fr");
  });
});
