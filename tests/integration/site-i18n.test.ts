import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GUEST_LOCALES } from "@/lib/i18n/locales";
import { pickTranslated } from "@/lib/i18n/localized";
import { listingTranslations, saveListingTranslations } from "@/lib/server/ai/listing";
import type { Authorized } from "@/lib/server/authz";
import { cancelBooking, createBooking } from "@/lib/server/bookings";
import { cardsByIds, searchHomes, suggestPlaces } from "@/lib/server/catalog";
import { db } from "@/lib/server/db";
import { listingPage } from "@/lib/server/listing-page";
import { parseSearchQuery } from "@/lib/search/params";
import { proxy } from "@/proxy";
import { day, findHome, makeUser, sigmaOrgId } from "./helpers";

/**
 * The guest site in seven languages: one address per language (proxy.ts), a home's texts in the guest languages
 * (typed by the team, confined to its organization), cards and neighbourhoods in the visitor's language, and the
 * language of a direct booking.
 */

const sigma = await sigmaOrgId();
const slug = `i18n-${Date.now()}`;
let home: Awaited<ReturnType<typeof findHome>>;
let listing: string;
let other: string;
let admin: Authorized;
let otherAdmin: Authorized;

beforeAll(async () => {
  home = await findHome({ place: "hivernage" });
  const place = await db.place.findUniqueOrThrow({ where: { slug: "medina" } });
  listing = (
    await db.listing.create({
      data: {
        category: "HOME",
        propertyType: "RIAD",
        title: "Riad des Orangers",
        description: "Un riad calme au cœur de la médina.",
        houseRules: "Pas de fête",
        placeId: place.id,
        address: "3 derb test",
        lat: 31.63,
        lng: -7.99,
        maxGuests: 4,
        bedrooms: 2,
        beds: 2,
        bathrooms: 1,
        priceCents: 120_000,
        organizationId: sigma,
        ownerId: home.ownerId,
      },
    })
  ).id;
  other = (await db.organization.create({ data: { name: "Autre gestionnaire i18n", slug } })).id;
  const a = await makeUser("I18nAdmin");
  const b = await makeUser("I18nOther");
  admin = { organizationId: sigma, user: { id: a.id, name: a.name, email: a.email, role: "ADMIN", twoFactorEnabled: true } };
  otherAdmin = { organizationId: other, user: { id: b.id, name: b.name, email: b.email, role: "ADMIN", twoFactorEnabled: true } };
});

afterAll(async () => {
  await db.listing.deleteMany({ where: { id: listing } });
  await db.organization.delete({ where: { id: other } });
});

describe("proxy: one address per language", () => {
  const call = (path: string, headers: Record<string, string> = {}) => proxy(new NextRequest(`http://localhost:3000${path}`, { headers }));

  it("sends an unprefixed public address to the visitor's language: their choice, else their browser's, else French", async () => {
    const byBrowser = await call("/", { "accept-language": "de-DE,de;q=0.9,en;q=0.5" });
    expect(byBrowser.status).toBe(307);
    expect(byBrowser.headers.get("location")).toBe("http://localhost:3000/de");
    expect(byBrowser.headers.get("vary")).toContain("Accept-Language");
    expect((await call("/homes", { "accept-language": "de", cookie: "sigma_lang=es" })).headers.get("location")).toBe("http://localhost:3000/es/homes");
    expect((await call("/aide", { "accept-language": "ja,ko" })).headers.get("location")).toBe("http://localhost:3000/fr/aide");
    expect((await call("/s/gueliz/homes?adults=2", { "accept-language": "ar-MA" })).headers.get("location")).toBe("http://localhost:3000/ar/s/gueliz/homes?adults=2");
    expect((await call(`/logements/${home.id}?checkin=${day(300)}`, { "accept-language": "it" })).headers.get("location")).toBe(`http://localhost:3000/it/logements/${home.id}?checkin=${day(300)}`);
    // A cookie that names no guest language is ignored.
    expect((await call("/", { cookie: "sigma_lang=zz", "accept-language": "nl" })).headers.get("location")).toBe("http://localhost:3000/nl");
  });

  it("serves /{locale}/… from the plain route, telling the page its language, and never sets a cookie", async () => {
    for (const l of GUEST_LOCALES) {
      const res = await call(`/${l}/homes`, { "accept-language": "fr" });
      expect(res.headers.get("x-middleware-rewrite"), l).toBe("http://localhost:3000/homes");
      expect(res.headers.get("x-middleware-request-x-sigma-locale"), l).toBe(l);
      expect(res.headers.get("content-language"), l).toBe(l);
      expect(res.headers.get("set-cookie"), l).toBeNull();
    }
    expect((await call("/ar")).headers.get("x-middleware-rewrite")).toBe("http://localhost:3000/");
    expect((await call(`/es/logements/${home.id}?adults=2`)).headers.get("x-middleware-rewrite")).toBe(`http://localhost:3000/logements/${home.id}?adults=2`);
    expect((await call("/", { "accept-language": "es" })).headers.get("set-cookie")).toBeNull();
  });

  it("private guest pages answer with a prefix too, never indexed; the rest of the site has no language address", async () => {
    const trips = await call("/es/trips");
    expect(trips.headers.get("x-middleware-rewrite")).toBe("http://localhost:3000/trips");
    expect(trips.headers.get("x-robots-tag")).toContain("noindex");
    expect((await call(`/de/logements/${home.id}/reserver?checkin=${day(300)}`)).headers.get("x-middleware-rewrite")).toBe(`http://localhost:3000/logements/${home.id}/reserver?checkin=${day(300)}`);
    expect((await call("/trips")).headers.get("x-middleware-rewrite")).toBeNull();
    for (const path of ["/es/admin", "/es/proprietaire", "/es/guide/abc", "/es/api/bookings", "/es/nope", "/es/logements/missing", "/ar/logements/missing/reserver"]) {
      expect((await call(path)).headers.get("x-middleware-rewrite"), path).toContain("/_logement-introuvable");
    }
  });

  it("a language is named by the address only: a header sent by the visitor is dropped", async () => {
    const res = await call("/trips", { "x-sigma-locale": "ar" });
    expect(res.headers.get("x-middleware-override-headers") ?? "").not.toContain("x-sigma-locale");
    expect(res.headers.get("x-middleware-request-x-sigma-locale")).toBeNull();
    // The team space keeps its own gate.
    expect((await call("/admin")).headers.get("location")).toBe("http://localhost:3000/login?next=%2Fadmin");
  });
});

describe("a home's texts in the guest languages", () => {
  it("are typed by the team, fall back to English then French, and stay in their organization", async () => {
    await saveListingTranslations(admin, listing, {
      en: { title: "Riad of the Orange Trees", description: "A quiet riad in the heart of the medina." },
      de: { title: "Riad der Orangenbäume", description: "" },
      ar: { title: "رياض أشجار البرتقال", description: "رياض هادئ في قلب المدينة العتيقة." },
    });
    expect(await listingTranslations(admin, listing)).toEqual({
      title: { en: "Riad of the Orange Trees", de: "Riad der Orangenbäume", ar: "رياض أشجار البرتقال" },
      description: { en: "A quiet riad in the heart of the medina.", ar: "رياض هادئ في قلب المدينة العتيقة." },
    });
    const page = (await listingPage(sigma, listing))!;
    expect(page.title).toBe("Riad des Orangers");
    expect(pickTranslated(page.title, page.titleTranslations, "de").text).toBe("Riad der Orangenbäume");
    // No German description: English; no Italian at all: English; French is the fiche.
    expect(pickTranslated(page.description, page.descriptionTranslations, "de")).toEqual({ text: "A quiet riad in the heart of the medina.", locale: "en" });
    expect(pickTranslated(page.title, page.titleTranslations, "it").locale).toBe("en");
    expect(pickTranslated(page.title, page.titleTranslations, "fr").text).toBe("Riad des Orangers");
    expect(pickTranslated(page.houseRules, page.houseRulesTranslations, "nl")).toEqual({ text: "Pas de fête", locale: "fr" });
    // The page still carries nothing of the guide but the rules' translations.
    expect(page).not.toHaveProperty("guide");

    // A blank text removes the language; the journal names the languages changed.
    await saveListingTranslations(admin, listing, { de: { title: "", description: "" } });
    expect((await listingTranslations(admin, listing))!.title).toEqual({ en: "Riad of the Orange Trees", ar: "رياض أشجار البرتقال" });
    const logs = await db.auditLog.findMany({ where: { organizationId: sigma, action: "listing.translations_updated", targetId: listing }, orderBy: { createdAt: "asc" } });
    expect(logs.map((l) => l.details)).toEqual([{ languages: ["en", "de", "ar"] }, { languages: ["de"] }]);

    // Another organization can neither read nor change them.
    expect(await listingTranslations(otherAdmin, listing)).toBeNull();
    await expect(saveListingTranslations(otherAdmin, listing, { en: { title: "Hacked", description: "x" } })).rejects.toThrow(/introuvable/);
    expect((await listingTranslations(admin, listing))!.title.en).toBe("Riad of the Orange Trees");
    expect(await listingPage(other, listing)).toBeNull();
  });

  it("the database only stores objects", async () => {
    await expect(db.$executeRaw`UPDATE "listings" SET "titleTranslations" = '[]'::jsonb WHERE "id" = ${listing}`).rejects.toThrow(/listings_translations_check/);
  });
});

describe("the catalogue in the visitor's language", () => {
  it("cards, prices and neighbourhoods are written in it; French is unchanged", async () => {
    const q = parseSearchQuery({});
    const fr = await searchHomes(sigma, "medina", q, 1);
    const de = await searchHomes(sigma, "medina", q, 1, "de");
    const ar = await searchHomes(sigma, "medina", q, 1, "ar");
    expect(fr.label).toBe("Médina");
    expect(de.label).toBe("Medina");
    expect(ar.label).toBe("المدينة العتيقة");
    expect(de.total).toBe(fr.total);
    const [f, d] = [fr.cards[0], de.cards.find((c) => c.id === fr.cards[0].id)!];
    expect(f.title).toMatch(/ · Médina$/);
    expect(f.priceSuffix).toBe("la nuit");
    expect(f.href).toBe(`/logements/${f.id}`);
    expect(d.title).toMatch(/ · Medina$/);
    expect(d.priceSuffix).toBe("pro Nacht");
    expect(d.ratingSoon).toBe("Bewertung folgt");
    expect(d.price).toMatch(/^[\d.]+ MAD$/);

    const [mine] = await cardsByIds(sigma, [listing], "en");
    expect(mine).toMatchObject({ title: "Riad · Medina", priceSuffix: "per night", price: "MAD 1,200" });
    expect(await cardsByIds(other, [listing], "en")).toEqual([]);
  });

  it("suggests neighbourhoods by their name in the visitor's language", async () => {
    expect((await suggestPlaces("medina", 8, "en")).map((p) => p.name)).toContain("Medina");
    expect((await suggestPlaces("المدينة", 8, "ar")).map((p) => p.slug)).toEqual(["medina"]);
    expect((await suggestPlaces("Palmeral", 8, "es")).map((p) => p.slug)).toContain("palmeraie");
    expect((await suggestPlaces("méd", 8)).map((p) => p.name)).toContain("Médina");
    expect((await suggestPlaces("", 8, "de")).length).toBeGreaterThan(3);
  });
});

describe("the language selector", () => {
  it("sets the cookie and goes back; an unknown language changes nothing", async () => {
    const { GET } = await import("@/app/langue/route");
    const ok = await GET(new Request("http://localhost:3100/langue?l=de&retour=/trips"));
    expect(ok.status).toBe(303);
    expect(ok.headers.get("set-cookie")).toContain("sigma_lang=de");
    const bad = await GET(new Request("http://localhost:3100/langue?l=ja&retour=/trips"));
    expect(bad.status).toBe(303);
    expect(bad.headers.get("set-cookie")).toBeNull();
  });
});

describe("a direct booking keeps the language of the page it was made from", () => {
  it("as the booking's guest language (guide and messages), unknown codes ignored", async () => {
    const guest = await makeUser("I18nGuest");
    const base = { listingId: listing, adults: 2, children: 0, infants: 0, pets: 0 };
    // No language on the request nor on the account: none on the stay.
    const b = await createBooking(sigma, guest.id, { ...base, checkIn: day(320), checkOut: day(322) });
    const a = await createBooking(sigma, guest.id, { ...base, checkIn: day(310), checkOut: day(312), locale: "nl" });
    // The account kept the language of its first booking: the next request without one takes it, another one wins.
    const c = await createBooking(sigma, guest.id, { ...base, checkIn: day(330), checkOut: day(332) });
    const d = await createBooking(sigma, guest.id, { ...base, checkIn: day(340), checkOut: day(342), locale: "de" });
    try {
      expect((await db.booking.findUniqueOrThrow({ where: { id: a.id } })).guestLocale).toBe("nl");
      expect((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).guestLocale).toBeNull();
      expect((await db.booking.findUniqueOrThrow({ where: { id: c.id } })).guestLocale).toBe("nl");
      expect((await db.booking.findUniqueOrThrow({ where: { id: d.id } })).guestLocale).toBe("de");
      expect((await db.user.findUniqueOrThrow({ where: { id: guest.id } })).guestLocale).toBe("nl");
      await expect(db.user.update({ where: { id: guest.id }, data: { guestLocale: "ja" } })).rejects.toThrow(/users_guest_locale_check/);
    } finally {
      for (const x of [a, b, c, d]) await cancelBooking(sigma, guest.id, x.id);
      await db.booking.deleteMany({ where: { id: { in: [a.id, b.id, c.id, d.id] } } });
    }
  });
});
