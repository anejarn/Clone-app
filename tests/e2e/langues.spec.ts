import { GUEST_LOCALE_COOKIE } from "../../lib/i18n/locales";
import { GUEST_LOCALES, LOCALE_INFO } from "../../lib/i18n/locales";
import { siteMessages } from "../../lib/i18n/site";
import { helpMessages } from "../../lib/i18n/site/help";
import { expect, test } from "./fixtures";

/**
 * The guest site in seven languages (docs/I18N_VOYAGEURS.md): one address per language with hreflang alternates,
 * the language detected from the browser, the selector and its cookie, Arabic right to left, and the same texts as
 * the catalogs. The browsers of the suite ask for French (playwright.config.ts).
 */

const HOME = "1000";

/** hreflang → pathname of the page's alternates. */
async function alternates(page: import("@playwright/test").Page) {
  return Object.fromEntries(
    await page.locator('head link[rel="alternate"][hreflang]').evaluateAll((links) => links.map((l) => [l.getAttribute("hreflang")!, new URL((l as HTMLLinkElement).href).pathname])),
  );
}

for (const l of GUEST_LOCALES) {
  test(`/${l}: the home page and a listing page are in that language, with lang, dir and hreflang`, async ({ page }) => {
    const m = siteMessages(l);
    const dir = LOCALE_INFO[l].dir;

    const res = await page.goto(`/${l}`);
    expect(res!.status()).toBe(200);
    expect(res!.headers()["content-language"]).toBe(l);
    await expect(page.locator("html")).toHaveAttribute("lang", l);
    await expect(page.locator("html")).toHaveAttribute("dir", dir);
    await expect(page.getByTestId("guest-shell")).toHaveAttribute("lang", l);
    await expect(page.getByTestId("guest-shell")).toHaveAttribute("dir", dir);
    await expect(page).toHaveTitle(m.pages.meta.title);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(m.pages.meta.homeHeading);
    await expect(page.getByRole("region", { name: m.pages.home.neighbourhoods })).toBeVisible();
    await expect(page.getByTestId("support-languages")).toHaveText(m.pages.footer.support);
    expect(await alternates(page)).toEqual({ fr: "/fr", es: "/es", en: "/en", it: "/it", nl: "/nl", de: "/de", ar: "/ar", "x-default": "/" });
    await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`/${l}$`));
    // Every public link stays in the language.
    await expect(page.locator("footer").getByRole("link", { name: m.pages.footer.homes, exact: true })).toHaveAttribute("href", `/${l}/homes`);

    await page.goto(`/${l}/logements/${HOME}`);
    await expect(page.locator("html")).toHaveAttribute("lang", l);
    await expect(page.locator("html")).toHaveAttribute("dir", dir);
    await expect(page.getByTestId("guest-shell")).toHaveAttribute("lang", l);
    await expect(page.getByRole("heading", { name: m.pages.listing.availability })).toBeVisible();
    await expect(page.getByRole("heading", { name: m.pages.listing.about, exact: true })).toBeVisible();
    await expect(page.getByTestId("booking-card").getByRole("button", { name: m.ui.planner.request })).toBeVisible();
    await expect(page.getByTestId("calendar-hint")).toContainText(/\S/);
    const alt = await alternates(page);
    for (const other of GUEST_LOCALES) expect(alt[other]).toBe(`/${other}/logements/${HOME}`);
    expect(alt["x-default"]).toBe(`/logements/${HOME}`);
    // No horizontal scroll, in either direction.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test("the document's language is set before the page's scripts run", async ({ page, javaScriptEnabled }) => {
  test.skip(javaScriptEnabled === false);
  // The static layout says lang="fr"; the inline script of <head> corrects it from the address at once.
  await page.goto("/ar", { waitUntil: "commit" });
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const html = await (await page.request.get("/de/aide")).text();
  expect(html).toContain('lang="de"');
  expect(html).toContain(helpMessages("de").sections.sejours);
});

test("an unprefixed address goes to the browser's language", async ({ browser, request }) => {
  for (const [accept, locale] of [
    ["nl-NL,nl;q=0.9,en;q=0.5", "nl"],
    ["ar-MA", "ar"],
    ["pt-BR,ja;q=0.8", "fr"],
  ] as const) {
    const res = await request.get("/homes", { headers: { "accept-language": accept }, maxRedirects: 0 });
    expect(res.status(), accept).toBe(307);
    expect(new URL(res.headers().location, "http://x").pathname, accept).toBe(`/${locale}/homes`);
    expect(res.headers()["set-cookie"], accept).toBeUndefined();
  }
  const context = await browser.newContext({ locale: "it-IT" });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page).toHaveURL(/\/it$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "it");
  await page.goto(`/logements/${HOME}?adults=2`);
  await expect(page).toHaveURL(new RegExp(`/it/logements/${HOME}\\?adults=2$`));
  // Private guest pages keep their plain address and follow the browser too.
  await page.goto("/wishlists");
  await expect(page).toHaveURL(/\/wishlists$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(siteMessages("it").pages.wishlists.title);
  // Browsing sets no cookie: the language cookie only exists once a language is chosen.
  expect((await context.cookies()).map((c) => c.name)).not.toContain(GUEST_LOCALE_COOKIE);
  await context.close();
});

test("the language selector changes the address and is remembered", async ({ page, context }) => {
  await page.goto("/fr/aide#sejours");
  const open = page.getByTestId("language-switcher-header").filter({ visible: true });
  await expect(open).toHaveAccessibleName(/Choisir la langue · Français/);
  await open.click();
  const menu = page.getByTestId("language-menu");
  await expect(menu.getByRole("menuitem")).toHaveText(GUEST_LOCALES.map((l) => LOCALE_INFO[l].nativeName));
  await expect(menu.getByRole("menuitem", { name: "Español" })).toHaveAttribute("href", "/es/aide");
  await menu.getByRole("menuitem", { name: "Deutsch" }).click();
  await expect(page).toHaveURL(/\/de\/aide#sejours$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(helpMessages("de").meta.title);
  expect((await context.cookies()).find((c) => c.name === GUEST_LOCALE_COOKIE)?.value).toBe("de");

  // Remembered: an address without a language now opens in German, private pages included.
  await page.goto("/");
  await expect(page).toHaveURL(/\/de$/);
  await page.goto("/wishlists");
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(siteMessages("de").pages.wishlists.title);

  // From a private page the selector goes through /langue and comes back to the same page.
  await page.getByTestId("language-switcher-footer").click();
  await page.getByTestId("language-menu").getByRole("menuitem", { name: "Nederlands" }).click();
  await expect(page).toHaveURL(/\/wishlists$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(siteMessages("nl").pages.wishlists.title);
  expect((await context.cookies()).find((c) => c.name === GUEST_LOCALE_COOKIE)?.value).toBe("nl");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "nl");
});

test("a language that is not the browser's holds through the private pages without a cookie", async ({ page, context }) => {
  // A French browser reading the Spanish site: the booking request and the sign-in page stay Spanish.
  await page.goto(`/es/logements/${HOME}`);
  await expect(page.locator("footer").getByRole("link", { name: siteMessages("es").pages.footer.trips })).toHaveAttribute("href", "/es/trips");
  await page.goto("/es/trips");
  await expect(page).toHaveURL(/\/es\/login\?next=(%2F|\/)trips$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(siteMessages("es").ui.login.signInTitle);
  expect((await context.cookies()).map((c) => c.name)).not.toContain(GUEST_LOCALE_COOKIE);
  // In the browser's own language the private pages keep their plain addresses.
  await page.goto(`/fr/logements/${HOME}`);
  await expect(page.locator("footer").getByRole("link", { name: "Mes séjours" })).toHaveAttribute("href", "/trips");
});

test("Arabic is laid out right to left: header, search, calendar and forms", async ({ page, isMobile }) => {
  const m = siteMessages("ar");
  await page.goto("/ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const width = page.viewportSize()!.width;
  const logo = (await page.getByRole("link", { name: m.ui.brand.home }).filter({ visible: true }).boundingBox())!;
  expect(logo.x).toBeGreaterThan(width / 2);
  if (!isMobile) {
    // The search bar reads from the right: the neighbourhood first, the button at the left end.
    const where = (await page.getByTestId("structured-search-input-field-query").boundingBox())!;
    const submit = (await page.getByTestId("structured-search-input-search-button").boundingBox())!;
    expect(where.x).toBeGreaterThan(submit.x);
    await page.getByRole("button", { name: m.ui.search.dates }).click();
    await expect(page.locator(".rdp-root")).toHaveAttribute("dir", "rtl");
  }

  await page.goto(`/ar/logements/${HOME}`);
  const calendar = page.locator("#disponibilites table").first();
  expect(await calendar.evaluate((el) => getComputedStyle(el).direction)).toBe("rtl");
  // Monday, the first day of the week, is the rightmost column.
  const headers = calendar.locator("thead th");
  expect((await headers.first().boundingBox())!.x).toBeGreaterThan((await headers.last().boundingBox())!.x);
  // Prices keep Latin digits, isolated left to right.
  await expect(page.getByTestId("booking-card")).toContainText(/\d[\d.]*\s?MAD/);
  await expect(page.getByTestId("booking-card")).not.toContainText(/[٠-٩]/);

  await page.goto("/ar/login");
  const email = page.getByLabel(m.ui.login.email);
  await expect(email).toBeVisible();
  expect(await email.evaluate((el) => getComputedStyle(el).direction)).toBe("rtl");
  await expect(page.getByRole("button", { name: m.ui.login.signIn })).toBeVisible();
});

test("a stay's total comes with indicative amounts in euros, pounds and dollars", async ({ page }) => {
  const m = siteMessages("en");
  await page.goto(`/en/logements/${HOME}`);
  const book = page.getByTestId("booking-card");
  if (await book.getByRole("button", { name: m.ui.planner.clearDates }).isVisible()) await book.getByRole("button", { name: m.ui.planner.clearDates }).click();
  for (let i = 0; i < 8; i += 1) await page.getByRole("button", { name: m.ui.planner.nextMonth }).click();
  const calendar = page.locator("#disponibilites");
  await calendar.locator(`button[aria-label*="${m.ui.planner.day.asArrival}"]:visible`).first().click();
  await calendar.locator(`button[aria-label*="${m.ui.planner.day.asDeparture}"]:visible`).first().click();
  await expect(book.getByTestId("stay-total")).toHaveText(/^MAD\s[\d,]+$/);
  await expect(book.getByTestId("indicative-total")).toHaveText(/^About €[\d,]+ · £[\d,]+ · \$[\d,]+ — indicative amounts; the price is in dirhams \(MAD\)\.$/);
});

test("a page that doesn't exist answers 404 in the address's language", async ({ page }) => {
  const res = await page.goto("/de/nulle-part");
  expect(res!.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(siteMessages("de").pages.notFound.title);
  await expect(page.getByRole("link", { name: siteMessages("de").pages.notFound.home })).toHaveAttribute("href", "/de");
  expect((await page.request.get("/xx/homes")).status()).toBe(404);
  expect((await page.request.get("/es/admin")).status()).toBe(404);
});
