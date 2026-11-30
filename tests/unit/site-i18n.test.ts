import { describe, expect, it } from "vitest";
import { languageHref } from "@/components/i18n/LanguageSwitcher";
import { guestsText } from "@/components/search/summary";
import { formatDate, formatDateTime, formatMad, formatPrice } from "@/lib/format";
import { LRI, PDI } from "@/lib/i18n/bidi";
import { convertMadCents, DEFAULT_INDICATIVE_RATES_MICROS, formatIndicative, indicativeAmounts, indicativeLine, indicativeRates } from "@/lib/i18n/currency";
import { fill, guestDate, guestDateRange, guestDateTime, guestDay, guestMad, guestMonth, guestNumber, guestPrice, guestPriceNumber, guestRating, guestTime, guestWeekdays, plural } from "@/lib/i18n/format";
import { acceptedLocale, fallbackChain, GUEST_LOCALES, HUMAN_SUPPORT_LOCALES, LOCALE_INFO, visitorLocale, type GuestLocale } from "@/lib/i18n/locales";
import { pickTranslated } from "@/lib/i18n/localized";
import { MESSAGES } from "@/lib/i18n/messages";
import { OWNER_LOCALES, ownerMessages } from "@/lib/i18n/owner";
import { isPrivateGuestPath, isPublicPath, languageAlternates, localizeHref, splitLocalePath, unlocalizedPath } from "@/lib/i18n/paths";
import { mergeFallback, SITE_CATALOGS, siteMessages } from "@/lib/i18n/site";
import { HELP_CATALOGS, helpMessages } from "@/lib/i18n/site/help";
import { localizePlace, matchingPlaceSlugs, placeName } from "@/lib/i18n/site/places";
import { DEFAULT_TEMPLATES } from "@/lib/messaging/defaults";
import { pickLocale } from "@/lib/messaging/template";

/** The guest site in seven languages: catalogs, fallback, formats, indicative currencies, addresses. */

const PLURAL_KEYS = new Set(["zero", "one", "two", "few", "many", "other"]);
const isPlural = (v: unknown): v is Record<string, string> => typeof v === "object" && v !== null && "one" in v && "other" in v && Object.keys(v).every((k) => PLURAL_KEYS.has(k));
/** Leaf paths; a plural object counts as one leaf (its categories differ by language). */
const keys = (o: object, prefix = ""): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === "object" && v && !isPlural(v) ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
const leaves = (o: object, prefix = ""): [string, string][] =>
  Object.entries(o).flatMap(([k, v]): [string, string][] => (typeof v === "object" && v ? leaves(v, `${prefix}${k}.`) : [[`${prefix}${k}`, v as string]]));
const placeholders = (s: string) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();
const tags = (s: string) => (s.match(/<\/?[a-z:]+>/g) ?? []).sort();

describe("the seven guest languages", () => {
  it("are French, Spanish, English, Italian, Dutch, German and Arabic (right to left)", () => {
    expect(GUEST_LOCALES).toEqual(["fr", "es", "en", "it", "nl", "de", "ar"]);
    expect(GUEST_LOCALES.filter((l) => LOCALE_INFO[l].dir === "rtl")).toEqual(["ar"]);
    expect(HUMAN_SUPPORT_LOCALES).toEqual(["fr", "en", "es", "ar"]);
    for (const l of ["fr", "en", "es", "ar"] as const) expect(OWNER_LOCALES).toContain(l);
  });

  it("fall back to English, then French", () => {
    expect(fallbackChain("de")).toEqual(["de", "en", "fr"]);
    expect(fallbackChain("en")).toEqual(["en", "fr"]);
    expect(fallbackChain("fr")).toEqual(["fr", "en"]);
  });

  it("a visitor's language: their choice, else their browser's, else French", () => {
    expect(visitorLocale({ cookie: "nl", acceptLanguage: "de" })).toBe("nl");
    expect(visitorLocale({ cookie: "zz", acceptLanguage: "pt-BR,it;q=0.8" })).toBe("it");
    expect(visitorLocale({ acceptLanguage: "ar-MA,fr;q=0.9" })).toBe("ar");
    expect(visitorLocale({})).toBe("fr");
    expect(acceptedLocale("ja,ko")).toBeNull();
  });
});

describe("site catalogs", () => {
  it("have exactly the French keys in every language, none empty", () => {
    const fr = keys(SITE_CATALOGS.fr).sort();
    expect(fr.length).toBeGreaterThan(350);
    for (const l of GUEST_LOCALES) {
      expect(keys(SITE_CATALOGS[l]).sort(), l).toEqual(fr);
      for (const [k, v] of leaves(SITE_CATALOGS[l])) expect(v.trim(), `${l} ${k}`).not.toBe("");
    }
  });

  it("keep the French placeholders and markup in every language", () => {
    const fr = new Map(leaves(SITE_CATALOGS.fr).filter(([k]) => !/\.(zero|one|two|few|many|other)$/.test(k)));
    for (const l of GUEST_LOCALES) {
      const own = new Map(leaves(SITE_CATALOGS[l]));
      for (const [k, v] of fr) {
        expect(placeholders(own.get(k) ?? ""), `${l} ${k}`).toEqual(placeholders(v));
        expect(tags(own.get(k) ?? ""), `${l} ${k}`).toEqual(tags(v));
      }
    }
  });

  it("have every plural form their language needs", () => {
    const pluralPaths = (o: object, prefix = ""): [string, Record<string, string>][] =>
      Object.entries(o).flatMap(([k, v]): [string, Record<string, string>][] => (isPlural(v) ? [[`${prefix}${k}`, v]] : typeof v === "object" && v ? pluralPaths(v, `${prefix}${k}.`) : []));
    for (const l of GUEST_LOCALES) {
      const categories = new Intl.PluralRules(LOCALE_INFO[l].intl).resolvedOptions().pluralCategories;
      for (const [k, forms] of pluralPaths(SITE_CATALOGS[l])) {
        // « many » is for millions in the Romance languages, « zero » for nothing to count: both may read as « other ».
        for (const c of categories) if (c !== "many" && c !== "zero") expect(forms[c], `${l} ${k} ${c}`).toBeTruthy();
        if (l === "ar") expect(forms.many, `ar ${k} many`).toBeTruthy();
      }
    }
  });

  it("a key missing in a language is read from English, then from French", () => {
    const source = { a: "A-fr", b: { c: "C-fr", d: "D-fr" }, n: { one: "{n} nuit", other: "{n} nuits" } };
    const en = { a: "A-en", b: { c: "C-en" }, n: { one: "{n} night", other: "{n} nights" } };
    const de = { b: { d: "  " }, n: undefined };
    expect(mergeFallback(source, [de, en, source])).toEqual({ a: "A-en", b: { c: "C-en", d: "D-fr" }, n: { one: "{n} night", other: "{n} nights" } });
    // A plural is taken whole: never one language's « one » with another's « other ».
    expect(mergeFallback(source, [{ n: { one: "x" } }, source]).n).toEqual(source.n);
    // The real catalogs are complete, so the merged texts are the language's own.
    expect(siteMessages("de").ui.search.submit).toBe("Suchen");
    expect(siteMessages("fr")).toEqual(SITE_CATALOGS.fr);
    expect(siteMessages("xx" as GuestLocale).ui.search.submit).toBe("Rechercher");
  });

  it("say on every page which languages the team answers in", () => {
    for (const l of GUEST_LOCALES) {
      expect(siteMessages(l).pages.footer.support.length, l).toBeGreaterThan(20);
      expect(helpMessages(l).support.length, l).toBeGreaterThan(20);
    }
    expect(siteMessages("fr").pages.footer.support).toBe("Notre équipe vous répond en français, en anglais, en espagnol et en arabe.");
    expect(siteMessages("en").pages.footer.support).toBe("Our team answers you in French, English, Spanish and Arabic.");
  });
});

describe("the other guest catalogs", () => {
  it("guide, check-in and reviews: the seven languages have the French keys and placeholders", () => {
    const fr = new Map(leaves(MESSAGES.fr));
    for (const l of GUEST_LOCALES) {
      const own = new Map(leaves(MESSAGES[l]));
      expect([...own.keys()].sort(), l).toEqual([...fr.keys()].sort());
      for (const [k, v] of fr) {
        expect(own.get(k)!.trim(), `${l} ${k}`).not.toBe("");
        expect(placeholders(own.get(k)!), `${l} ${k}`).toEqual(placeholders(v));
      }
    }
  });

  it("help page: the seven languages have the French keys, placeholders and links", () => {
    const fr = new Map(leaves(HELP_CATALOGS.fr));
    for (const l of GUEST_LOCALES) {
      const own = new Map(leaves(HELP_CATALOGS[l]));
      expect([...own.keys()].sort(), l).toEqual([...fr.keys()].sort());
      for (const [k, v] of fr) {
        expect(own.get(k)!.trim(), `${l} ${k}`).not.toBe("");
        expect(placeholders(own.get(k)!), `${l} ${k}`).toEqual(placeholders(v));
        expect(tags(own.get(k)!), `${l} ${k}`).toEqual(tags(v));
      }
    }
  });

  it("owner portal: Spanish has the French keys", () => {
    expect(keys(ownerMessages("es")).sort()).toEqual(keys(ownerMessages("fr")).sort());
    expect(ownerMessages("es").nav.statements).toBe("Extractos");
  });

  it("guest messages: every default template has the seven languages, with the French placeholders", () => {
    const ph = (s: string) => [...new Set(s.match(/\{[a-z_]+\??\}/g) ?? [])].sort();
    for (const t of DEFAULT_TEMPLATES) {
      for (const l of GUEST_LOCALES) {
        expect(t.bodies[l]?.trim(), `${t.name} ${l}`).toBeTruthy();
        expect(t.subjects[l]?.trim(), `${t.name} ${l}`).toBeTruthy();
        expect(ph(t.bodies[l]), `${t.name} ${l}`).toEqual(ph(t.bodies.fr));
        expect(ph(t.subjects[l]), `${t.name} ${l}`).toEqual(ph(t.subjects.fr));
      }
    }
    // A template an organization wrote in three languages: Dutch reads the English text, never nothing.
    expect(pickLocale({ fr: "Bonjour", en: "Hello" }, "nl")).toEqual({ locale: "en", text: "Hello" });
    expect(pickLocale({ fr: "Bonjour" }, "ar")).toEqual({ locale: "fr", text: "Bonjour" });
  });
});

describe("dates, numbers and prices in each language's format", () => {
  const day = new Date("2026-11-24T00:00:00Z");
  const iso = (s: string) => s.replace(new RegExp(`[${LRI}${PDI}]`, "g"), "");

  it("French is lib/format.ts to the character", () => {
    expect(guestDate(day, "fr")).toBe(formatDate(day));
    expect(guestPrice(139_200, "fr")).toBe(formatPrice(139_200));
    expect(guestPrice(-34_750, "fr")).toBe(formatPrice(-34_750));
    expect(guestMad(125_050, "fr")).toBe(formatMad(125_050));
    expect(guestRating(4.92, "fr")).toBe("4,92");
  });

  it("dates", () => {
    expect(GUEST_LOCALES.map((l) => iso(guestDate(day, l)))).toEqual(["24/11/2026", "24/11/2026", "24/11/2026", "24/11/2026", "24-11-2026", "24.11.2026", "24/11/2026"]);
    expect(guestDay(day, "en")).toBe("24 Nov");
    expect(guestDay(day, "de")).toBe("24. Nov.");
    expect(guestDateRange(new Date("2026-01-08T00:00:00Z"), new Date("2026-01-10T00:00:00Z"), "fr")).toBe("8–10 janv.");
    expect(guestDateRange(new Date("2026-01-08T00:00:00Z"), new Date("2026-01-10T00:00:00Z"), "en")).toMatch(/^8\s?–\s?10 Jan$/);
    expect(guestMonth(day, "es")).toBe("noviembre de 2026");
    expect(guestMonth(day, "ar")).toMatch(/2026/);
    expect(guestWeekdays("fr")).toEqual(["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."]);
    expect(guestWeekdays("de")[0]).toBe("Mo");
    expect(guestWeekdays("ar")).toHaveLength(7);
    // An instant, in Marrakech time (the same clock as lib/format.ts formatDateTime), 24-hour.
    const at = guestDateTime(new Date("2026-10-18T13:05:00Z"), "de");
    expect(at.date).toBe("18.10.2026");
    expect(formatDateTime(new Date("2026-10-18T13:05:00Z"))).toBe(`18/10/2026 à ${at.time}`);
    expect(guestTime(900, "it")).toBe("15:00");
  });

  it("Arabic keeps Latin digits and isolates dates and amounts left to right", () => {
    expect(guestDate(day, "ar")).toBe(`${LRI}24/11/2026${PDI}`);
    expect(guestPrice(139_200, "ar")).toBe(`${LRI}1.392 MAD${PDI}`);
    expect(guestTime(900, "ar")).toBe(`${LRI}15:00${PDI}`);
    expect(guestNumber(1392, "ar")).toBe("1.392");
    for (const s of [guestDate(day, "ar"), guestPrice(139_200, "ar"), guestMonth(day, "ar"), guestDay(day, "ar")]) expect(s).not.toMatch(/[٠-٩‎‏]/);
  });

  it("prices in dirhams: whole dirhams, halves away from zero, the language's separators", () => {
    expect(GUEST_LOCALES.map((l) => iso(guestPrice(139_200, l)))).toEqual(["1 392 MAD", "1.392 MAD", "MAD 1,392", "1.392 MAD", "MAD 1.392", "1.392 MAD", "1.392 MAD"]);
    expect(guestPrice(34_750, "en")).toBe("MAD 348");
    expect(guestPrice(-34_750, "de")).toBe("-348 MAD");
    expect(guestPrice(-40, "en")).toBe("MAD 0");
    expect(guestPriceNumber(120_000, "fr")).toBe("1 200");
    expect(guestPriceNumber(120_000, "en")).toBe("1,200");
    expect(guestPriceNumber(120_000, "nl")).toBe("1.200");
  });

  it("amounts to the centime, no « ,00 »", () => {
    expect(guestMad(125_050, "en")).toBe("MAD 1,250.50");
    expect(guestMad(125_050, "de")).toBe("1.250,50 MAD");
    expect(guestMad(35_000, "es")).toBe("350 MAD");
    expect(() => guestMad(1.5, "en")).toThrow(RangeError);
  });

  it("plurals follow each language's rules", () => {
    const nights = (l: GuestLocale, n: number) => plural(siteMessages(l).ui.counts.nights, n, l);
    expect([1, 2, 5].map((n) => nights("fr", n))).toEqual(["1 nuit", "2 nuits", "5 nuits"]);
    expect([1, 2].map((n) => nights("en", n))).toEqual(["1 night", "2 nights"]);
    expect([1, 3].map((n) => nights("de", n))).toEqual(["1 Nacht", "3 Nächte"]);
    expect([1, 2, 3, 11, 100].map((n) => nights("ar", n))).toEqual(["ليلة واحدة", "ليلتان", "3 ليالٍ", "11 ليلة", "100 ليلة"]);
    expect(plural({ one: "{n} x", other: "{n} xs" }, 1200, "en")).toBe("1,200 xs");
    expect(fill("{a} {b}", { a: 1 })).toBe("1 {b}");
  });

  it("a party of guests", () => {
    const g = { adults: 2, children: 1, infants: 1, pets: 2 };
    expect(guestsText(g, siteMessages("fr").ui.counts, "fr")).toBe("3 voyageurs, 1 bébé, 2 animaux");
    expect(guestsText(g, siteMessages("en").ui.counts, "en")).toBe("3 guests, 1 infant, 2 pets");
    expect(guestsText({ adults: 1, children: 0, infants: 0, pets: 0 }, siteMessages("nl").ui.counts, "nl")).toBe("1 gast");
    expect(guestsText({ adults: 0, children: 0, infants: 0, pets: 0 }, siteMessages("es").ui.counts, "es")).toBe("");
  });
});

describe("indicative amounts in euros, pounds and dollars", () => {
  const rates = { EUR: 10_850_000, GBP: 12_500_000, USD: 10_000_000 };

  it("convert MAD centimes at a rate in millionths of dirham, rounded half away from zero", () => {
    expect(convertMadCents(108_500, "EUR", rates)).toBe(10_000);
    expect(convertMadCents(100_000, "EUR", rates)).toBe(9_217);
    expect(convertMadCents(125_000, "GBP", rates)).toBe(10_000);
    expect(convertMadCents(410_000, "USD", rates)).toBe(41_000);
    expect(convertMadCents(-108_500, "EUR", rates)).toBe(-10_000);
    expect(convertMadCents(0, "USD", rates)).toBe(0);
    // 1 centime at 10,85 MAD per euro is 0,09 euro cent: rounds to 0; 6 centimes are 0,55: rounds to 1.
    expect(convertMadCents(1, "EUR", rates)).toBe(0);
    expect(convertMadCents(6, "EUR", rates)).toBe(1);
    expect(indicativeAmounts(1_085_000, rates)).toEqual({ EUR: 100_000, GBP: 86_800, USD: 108_500 });
    expect(() => convertMadCents(10.5, "EUR", rates)).toThrow(RangeError);
    expect(() => convertMadCents(100, "EUR", { ...rates, EUR: 0 })).toThrow(RangeError);
  });

  it("the organization's own EUR rate replaces the default; the others stay the configured ones", () => {
    expect(indicativeRates()).toEqual(DEFAULT_INDICATIVE_RATES_MICROS);
    expect(indicativeRates({ eurRateMicros: null })).toEqual(DEFAULT_INDICATIVE_RATES_MICROS);
    expect(indicativeRates({ eurRateMicros: 10_850_000 })).toEqual({ ...DEFAULT_INDICATIVE_RATES_MICROS, EUR: 10_850_000 });
    expect(indicativeRates({ eurRateMicros: -5 }).EUR).toBe(DEFAULT_INDICATIVE_RATES_MICROS.EUR);
    for (const r of Object.values(DEFAULT_INDICATIVE_RATES_MICROS)) expect(r).toBeGreaterThan(5_000_000);
  });

  it("are shown rounded to the unit, in the language's format", () => {
    expect(formatIndicative(125_049, "EUR", "fr")).toBe("1 250 €");
    expect(formatIndicative(125_050, "EUR", "en")).toBe("€1,251");
    expect(formatIndicative(125_000, "GBP", "en")).toBe("£1,250");
    expect(formatIndicative(125_000, "USD", "de")).toBe("1.250 $");
    expect(formatIndicative(125_000, "EUR", "nl")).toBe("€ 1.250");
    expect(formatIndicative(125_000, "USD", "ar")).toBe(`${LRI}1.250 $${PDI}`);
    expect(indicativeLine(1_085_000, rates, "en")).toBe("€1,000 · £868 · $1,085");
    expect(() => formatIndicative(1.5, "EUR", "fr")).toThrow(RangeError);
  });
});

describe("one address per language", () => {
  it("splits a language prefix", () => {
    expect(splitLocalePath("/es/logements/abc")).toEqual({ locale: "es", path: "/logements/abc" });
    expect(splitLocalePath("/ar")).toEqual({ locale: "ar", path: "/" });
    expect(splitLocalePath("/ar/")).toEqual({ locale: "ar", path: "/" });
    expect(splitLocalePath("/admin")).toBeNull();
    expect(splitLocalePath("/xx/homes")).toBeNull();
    expect(splitLocalePath("/english")).toBeNull();
    expect(unlocalizedPath("/de/aide")).toBe("/aide");
    expect(unlocalizedPath("/trips")).toBe("/trips");
  });

  it("knows the public pages and the private guest pages", () => {
    for (const p of ["/", "/homes", "/experiences", "/services", "/aide", "/logements/1000", "/s/gueliz/homes"]) expect(isPublicPath(p), p).toBe(true);
    for (const p of ["/trips", "/wishlists", "/login", "/logements/1000/reserver", "/admin", "/proprietaire", "/guide/abc", "/api/bookings", "/s/gueliz"]) expect(isPublicPath(p), p).toBe(false);
    for (const p of ["/trips", "/wishlists", "/login", "/logements/1000/reserver"]) expect(isPrivateGuestPath(p), p).toBe(true);
    for (const p of ["/admin", "/proprietaire", "/guide/abc", "/logements/1000"]) expect(isPrivateGuestPath(p), p).toBe(false);
  });

  it("prefixes public pages, keeps query and fragment, leaves the rest alone", () => {
    expect(localizeHref("/", "es")).toBe("/es");
    expect(localizeHref("/aide#cookies", "de")).toBe("/de/aide#cookies");
    expect(localizeHref("/s/gueliz/homes?adults=2", "ar")).toBe("/ar/s/gueliz/homes?adults=2");
    expect(localizeHref("/es/homes", "nl")).toBe("/nl/homes");
    expect(localizeHref("/trips", "es")).toBe("/trips");
    expect(localizeHref("/es/trips", "es")).toBe("/trips");
    expect(localizeHref("/admin/biens", "en")).toBe("/admin/biens");
    expect(localizeHref("/guide/abc?lang=en", "it")).toBe("/guide/abc?lang=en");
    expect(localizeHref("https://example.com/", "es")).toBe("https://example.com/");
    expect(localizeHref("//evil.example/", "es")).toBe("//evil.example/");
    expect(localizeHref("#top", "es")).toBe("#top");
  });

  it("carries the prefix to the private guest pages when the page's language is not the visitor's own", () => {
    expect(localizeHref("/trips", "es", true)).toBe("/es/trips");
    expect(localizeHref("/login?next=/trips", "ar", true)).toBe("/ar/login?next=/trips");
    expect(localizeHref("/logements/1000/reserver?checkin=2027-01-01", "de", true)).toBe("/de/logements/1000/reserver?checkin=2027-01-01");
    expect(localizeHref("/admin", "es", true)).toBe("/admin");
  });

  it("lists the hreflang alternates of a page, x-default on the unprefixed address", () => {
    expect(languageAlternates("/logements/1000")).toEqual({
      fr: "/fr/logements/1000",
      es: "/es/logements/1000",
      en: "/en/logements/1000",
      it: "/it/logements/1000",
      nl: "/nl/logements/1000",
      de: "/de/logements/1000",
      ar: "/ar/logements/1000",
      "x-default": "/logements/1000",
    });
    expect(languageAlternates("/")["x-default"]).toBe("/");
    expect(languageAlternates("/").ar).toBe("/ar");
  });

  it("the language selector: an address per language on public pages, /langue on private ones", () => {
    expect(languageHref("/fr/homes", "?x=1#a", "de")).toBe("/de/homes?x=1#a");
    expect(languageHref("/fr", "", "ar")).toBe("/ar");
    expect(languageHref("/trips", "", "es")).toBe("/langue?l=es&retour=%2Ftrips");
    expect(languageHref("/es/login", "?next=/trips", "it")).toBe("/langue?l=it&retour=%2Flogin%3Fnext%3D%2Ftrips");
  });
});

describe("texts the team types in several languages", () => {
  it("a home's title: the language, else English, else the French fiche", () => {
    const tr = { en: "Bright riad", de: "Helles Riad", es: "  " };
    expect(pickTranslated("Riad lumineux", tr, "de")).toEqual({ text: "Helles Riad", locale: "de" });
    expect(pickTranslated("Riad lumineux", tr, "es")).toEqual({ text: "Bright riad", locale: "en" });
    expect(pickTranslated("Riad lumineux", tr, "fr")).toEqual({ text: "Riad lumineux", locale: "fr" });
    expect(pickTranslated("Riad lumineux", {}, "ar")).toEqual({ text: "Riad lumineux", locale: "fr" });
    expect(pickTranslated("Riad lumineux", null, "nl")).toEqual({ text: "Riad lumineux", locale: "fr" });
    // A French text stored by mistake among the translations never replaces the fiche.
    expect(pickTranslated("Riad lumineux", { fr: "Autre" }, "it")).toEqual({ text: "Riad lumineux", locale: "fr" });
  });

  it("neighbourhoods: named in the visitor's language, found by that name", () => {
    expect(placeName({ slug: "medina", name: "Médina" }, "fr")).toBe("Médina");
    expect(placeName({ slug: "medina", name: "Médina" }, "en")).toBe("Medina");
    expect(placeName({ slug: "ailleurs", name: "Ailleurs" }, "en")).toBe("Ailleurs");
    expect(localizePlace({ slug: "gueliz", name: "Guéliz", tagline: "Cafés, galeries et boutiques", lat: 1 }, "de")).toEqual({ slug: "gueliz", name: "Guéliz", tagline: "Cafés, Galerien und Boutiquen", lat: 1 });
    expect(matchingPlaceSlugs("المدينة", "", "ar")).toEqual(["medina"]);
    expect(matchingPlaceSlugs("palmeral", "palmeral", "es")).toEqual(["palmeraie"]);
    expect(matchingPlaceSlugs("zzz", "zzz", "en")).toEqual([]);
  });
});
