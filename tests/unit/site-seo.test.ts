import { describe, expect, it } from "vitest";
import { isPublicPath, localizeHref } from "@/lib/i18n/paths";
import { paragraphs, parseNeighbourhoodTexts, textsFromForm } from "@/lib/site/neighbourhood";
import { jsonLdText, listingJsonLd, sitemapEntries } from "@/lib/site/seo";

/** Search engines (V2-3): sitemap entries with hreflang, structured data, neighbourhood pages' texts and addresses. */

describe("neighbourhood pages", () => {
  it("are public pages with one address per language", () => {
    expect(isPublicPath("/quartiers/gueliz")).toBe(true);
    expect(isPublicPath("/quartiers/gueliz/x")).toBe(false);
    expect(localizeHref("/quartiers/gueliz", "ar")).toBe("/ar/quartiers/gueliz");
  });

  it("keep the staff's texts by guest language only", () => {
    expect(parseNeighbourhoodTexts({ fr: { intro: " Bonjour ", body: "" }, xx: { intro: "no" }, en: { intro: "", body: "" }, es: "bad" })).toEqual({ fr: { intro: "Bonjour", body: "" } });
    expect(parseNeighbourhoodTexts(null)).toEqual({});
    expect(textsFromForm((k) => (k === "intro_de" ? "Hallo" : k === "body_de" ? "A\n\nB" : ""))).toEqual({ de: { intro: "Hallo", body: "A\n\nB" } });
    expect(paragraphs("Un\nparagraphe\n\n  Deux  \n\n\n")).toEqual(["Un paragraphe", "Deux"]);
  });
});

describe("sitemap", () => {
  it("lists each public path in the seven languages, each with every hreflang and x-default", () => {
    const e = sitemapEntries("https://site.example/", [{ path: "/" }, { path: "/quartiers/medina", lastModified: new Date("2027-01-01T00:00:00Z") }]);
    expect(e).toHaveLength(14);
    expect(e.slice(0, 7).map((x) => x.url)).toEqual(["https://site.example/fr", "https://site.example/es", "https://site.example/en", "https://site.example/it", "https://site.example/nl", "https://site.example/de", "https://site.example/ar"]);
    const m = e.find((x) => x.url === "https://site.example/es/quartiers/medina")!;
    expect(m.lastModified).toEqual(new Date("2027-01-01T00:00:00Z"));
    expect(m.alternates.languages).toMatchObject({ fr: "https://site.example/fr/quartiers/medina", ar: "https://site.example/ar/quartiers/medina", "x-default": "https://site.example/quartiers/medina" });
    expect(Object.keys(m.alternates.languages)).toHaveLength(8);
  });
});

describe("structured data", () => {
  const ld = listingJsonLd({
    url: "https://site.example/en/logements/abc",
    name: "Riad </script> Jardin",
    description: "Calm",
    images: ["https://site.example/a.jpg"],
    neighbourhood: "Medina",
    city: "Marrakech",
    country: "MA",
    lat: 31.62951,
    lng: -7.98912,
    maxGuests: 4,
    bedrooms: 2,
    bathrooms: 1.5,
    amenities: ["Wi-Fi", "Pool"],
    priceCents: 125_050,
    rating: { value: 4.876, count: 12 },
    brand: "Org",
    locale: "en",
  });
  it("a LodgingBusiness offering an Accommodation, the neighbourhood's position, the price in MAD", () => {
    expect(ld).toMatchObject({
      "@type": "LodgingBusiness",
      address: { addressLocality: "Marrakech", addressRegion: "Medina", addressCountry: "MA" },
      geo: { latitude: 31.63, longitude: -7.989 },
      aggregateRating: { ratingValue: 4.88, reviewCount: 12 },
      containsPlace: { "@type": "Accommodation", numberOfBedrooms: 2, occupancy: { maxValue: 4 } },
      makesOffer: { priceSpecification: { price: "1250.50", priceCurrency: "MAD" } },
    });
  });
  it("can't close its script tag", () => {
    const text = jsonLdText(ld);
    expect(text).not.toMatch(/<\/script>/i);
    expect(JSON.parse(text).name).toBe("Riad </script> Jardin");
  });
});
