/**
 * Countries for nationality, residence and document issuance: ISO 3166-1 alpha-2 codes with their French names, from
 * the runtime's Intl data (no list to maintain by hand). Codes Intl knows that are not countries a document can name
 * (EU, UN, pseudo-regions, deprecated or duplicate codes) are left out, and so is EH: for Morocco the Sahara is
 * Moroccan territory, a person living there resides in Morocco (MA).
 */
const EXCLUDED = new Set(
  "AC AN BU CP CS DD DG DY EA EH EU EZ FX HV IC NH QO RH SU TA TP UK UN VD XA XB YD YU ZR ZZ".split(" "),
);

let cached: { code: string; name: string }[] | undefined;

const byLanguage = new Map<string, { code: string; name: string }[]>();

/** The same countries named in another language (« ar », « en »), for the back-office in that language; French by default. */
export function countries(language = "fr"): { code: string; name: string }[] {
  if (language !== "fr") {
    const known = byLanguage.get(language);
    if (known) return known;
    const dn = new Intl.DisplayNames([language], { type: "region", fallback: "code" });
    const list = countries()
      .map((c) => ({ code: c.code, name: dn.of(c.code) ?? c.name }))
      .sort((x, y) => x.name.localeCompare(y.name, language));
    byLanguage.set(language, list);
    return list;
  }
  if (cached) return cached;
  const dn = new Intl.DisplayNames(["fr"], { type: "region", fallback: "code" });
  const out: { code: string; name: string }[] = [];
  for (let a = 65; a <= 90; a += 1) {
    for (let b = 65; b <= 90; b += 1) {
      const code = String.fromCharCode(a, b);
      if (EXCLUDED.has(code)) continue;
      let name: string | undefined;
      try {
        name = dn.of(code);
      } catch {
        name = undefined;
      }
      if (name && name !== code) out.push({ code, name });
    }
  }
  cached = out.sort((x, y) => x.name.localeCompare(y.name, "fr"));
  return cached;
}

export function isCountryCode(code: unknown): code is string {
  return typeof code === "string" && /^[A-Z]{2}$/.test(code) && countries().some((c) => c.code === code);
}

/** "Maroc" for "MA"; the code itself when unknown; "" for null. */
export function countryName(code: string | null | undefined, language = "fr"): string {
  if (!code) return "";
  return countries(language).find((c) => c.code === code)?.name ?? code;
}

const byLocale = new Map<string, { code: string; name: string }[]>();

/** The same countries named and sorted in another language (the guest's online check-in, Lot 9a). */
export function countriesIn(locale: string): { code: string; name: string }[] {
  if (locale === "fr") return countries();
  const hit = byLocale.get(locale);
  if (hit) return hit;
  const dn = new Intl.DisplayNames([locale], { type: "region", fallback: "code" });
  const list = countries()
    .map((c) => ({ code: c.code, name: dn.of(c.code) ?? c.name }))
    .sort((x, y) => x.name.localeCompare(y.name, locale));
  byLocale.set(locale, list);
  return list;
}
