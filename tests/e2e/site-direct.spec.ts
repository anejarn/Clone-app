import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { DEMO_PASSWORD, DEMO_TOTP_SECRET } from "../../prisma/fixtures";
import { totpCode } from "../support/totp";
import { expect, signUp, stayDays, test } from "./fixtures";

/**
 * V2-3 and V2-4 in the browser, desktop and phone (the projects share the database: each uses its own home, nights and
 * code): a promo code made by an associé and applied to a direct booking request; a neighbourhood page in two
 * languages with its hreflang alternates, the sitemap and robots.txt, the listing's structured data; a price changed
 * by hand then undone from the price journal.
 */

async function audit(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), label).toEqual([]);
}

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function signInStaff(page: Page, next: string) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Adresse e-mail").fill("amine@demo.sigma.test");
  await page.getByLabel("Mot de passe").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(totpCode(DEMO_TOTP_SECRET));
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page).toHaveURL(new RegExp(`${next.replace(/[/?]/g, "\\$&")}$`));
}

const money = (s: string) => Number(s.replace(/[^\d]/g, ""));

test("a promo code made by an associé lowers the nights of a direct booking request", async ({ page, browser }, info) => {
  const code = `E2E${Date.now().toString(36).toUpperCase()}${info.project.name === "mobile" ? "M" : "D"}`;
  await signInStaff(page, "/admin/site/codes-promo");
  const create = page.getByTestId("promo-new");
  await create.getByLabel(/^Code/).fill(code);
  await create.getByLabel("Valeur (% ou MAD)").fill("15");
  await create.getByLabel("Séjour minimum (nuits)").fill("2");
  await create.getByRole("button", { name: "Créer le code" }).click();
  await expect(create.getByRole("status")).toHaveText("Code créé.");
  await expect(page.getByTestId("promo-row").filter({ hasText: code })).toContainText("15 % sur les nuits");
  expect(await noSideScroll(page)).toBe(true);
  await audit(page, "/admin/site/codes-promo");

  // A guest, in their own browser.
  const baseURL = info.project.use.baseURL ?? "http://localhost:3100";
  const guestContext = await browser.newContext({ baseURL, locale: "fr-FR", ...(info.project.use.viewport && { viewport: info.project.use.viewport }) });
  const guest = await guestContext.newPage();
  await guestContext.addCookies([{ name: "sigma_consent", value: "ok", url: baseURL }]);
  await signUp(guest);
  await guest.goto("/fr/quartiers/hivernage");
  await guest.getByTestId("neighbourhood-page").getByTestId("card-container").nth(info.project.name === "mobile" ? 2 : 1).click();
  await expect(guest).toHaveURL(/\/logements\/\d+/);
  const id = /\/logements\/(\d+)/.exec(guest.url())![1];
  const d = stayDays(info, info.project.name === "mobile" ? 290 : 280);
  await guest.goto(`/logements/${id}/reserver?checkin=${d(0)}&checkout=${d(4)}&adults=2`);
  const total = money((await guest.getByTestId("request-total").textContent())!);
  await guest.getByLabel("Code promo").fill("nope-code");
  await guest.getByRole("button", { name: "Appliquer" }).click();
  await expect(guest.getByTestId("promo-problem")).toHaveText("Ce code promo n'existe pas.");
  await guest.getByLabel("Code promo").fill(code.toLowerCase());
  await guest.getByRole("button", { name: "Appliquer" }).click();
  await expect(guest.getByTestId("request-discount")).toBeVisible();
  await expect(guest.getByTestId("request-breakdown")).toContainText(`Code promo ${code}`);
  const discount = money((await guest.getByTestId("request-discount").textContent())!);
  expect(discount).toBeGreaterThan(0);
  await expect.poll(async () => money((await guest.getByTestId("request-total").textContent())!)).toBe(total - discount);
  await guest.getByRole("button", { name: "Envoyer la demande" }).click();
  await expect(guest).toHaveURL(/\/trips$/);
  await guestContext.close();

  await page.reload();
  await expect(page.getByTestId("promo-row").filter({ hasText: code })).toContainText("1");
});

test("a neighbourhood page in two languages, with hreflang, the sitemap and structured data", async ({ page, request }) => {
  const fr = await page.goto("/fr/quartiers/hivernage");
  expect(fr?.status()).toBe(200);
  expect(fr?.headers()["content-language"]).toBe("fr");
  await expect(page.getByTestId("neighbourhood-title")).toHaveText("Séjourner à Hivernage");
  await expect(page.getByTestId("neighbourhood-page").getByTestId("card-container").first()).toBeVisible();
  const alternates = await page.locator('link[rel="alternate"][hreflang]').evaluateAll((ls) => Object.fromEntries(ls.map((l) => [l.getAttribute("hreflang"), l.getAttribute("href")])));
  expect(alternates.en).toMatch(/\/en\/quartiers\/hivernage$/);
  expect(alternates.ar).toMatch(/\/ar\/quartiers\/hivernage$/);
  expect(alternates["x-default"]).toMatch(/[^a-z]\/quartiers\/hivernage$/);
  expect(await page.locator('link[rel="canonical"]').getAttribute("href")).toMatch(/\/fr\/quartiers\/hivernage$/);
  expect(await noSideScroll(page)).toBe(true);
  await audit(page, "/fr/quartiers/hivernage");

  const en = await page.goto("/en/quartiers/hivernage");
  expect(en?.headers()["content-language"]).toBe("en");
  await expect(page.getByTestId("neighbourhood-title")).toHaveText("Staying in Hivernage");
  expect(await page.locator('link[rel="canonical"]').getAttribute("href")).toMatch(/\/en\/quartiers\/hivernage$/);
  // From a listing card to the home, which links back to its neighbourhood and carries its structured data.
  await page.getByTestId("neighbourhood-page").getByTestId("card-container").first().click();
  await expect(page).toHaveURL(/\/en\/logements\/\d+/);
  const ld = JSON.parse((await page.getByTestId("listing-jsonld").textContent())!);
  expect(ld).toMatchObject({ "@type": "LodgingBusiness", inLanguage: "en", containsPlace: { "@type": "Accommodation" }, makesOffer: { priceSpecification: { priceCurrency: "MAD" } } });
  expect(ld.address.addressRegion).toBe("Hivernage");
  await expect(page.getByTestId("neighbourhood-link")).toHaveAttribute("href", "/en/quartiers/hivernage");

  expect((await page.goto("/fr/quartiers/atlantide"))?.status()).toBe(404);

  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.ok()).toBe(true);
  const xml = await sitemap.text();
  for (const l of ["fr", "es", "en", "it", "nl", "de", "ar"]) expect(xml).toContain(`/${l}/quartiers/hivernage</loc>`);
  expect(xml).toMatch(/<xhtml:link rel="alternate" hreflang="ar" href="[^"]*\/ar\/quartiers\/hivernage"/);
  expect(xml).toContain('hreflang="x-default"');
  expect(xml).not.toContain("/reserver");
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toMatch(/Sitemap: http.*\/sitemap\.xml/);
  expect(robots).toContain("Disallow: /admin");
});

test("a price set by hand is journaled and undone from the price journal", async ({ page }, info) => {
  page.on("dialog", (d) => d.accept());
  await signInStaff(page, "/admin/revenus");
  const row = page.getByTestId("revenue-home").filter({ hasText: "À configurer" }).nth(info.project.name === "mobile" ? 1 : 0);
  await row.getByRole("link").click();
  await expect(page).toHaveURL(/\/admin\/revenus\/\d+$/);
  const night = stayDays(info, info.project.name === "mobile" ? 330 : 320)(0);
  const form = page.getByTestId("manual-prices");
  await form.getByLabel("Première nuit").fill(night);
  await form.getByLabel("Dernière nuit (incluse)").fill(night);
  await form.getByLabel("Prix par nuit (MAD)").fill("4321");
  await form.getByLabel("Raison (obligatoire)").fill("Test e2e : congrès");
  await form.getByRole("button", { name: "Fixer le prix" }).click();
  await expect(form.getByRole("status")).toHaveText("Prix fixé : 1 nuit modifiée.");
  const history = page.getByTestId("price-journal").getByTestId("journal-batch").first();
  await expect(history).toContainText("Saisie à la main");
  await expect(history).toContainText("Raison : Test e2e : congrès");
  expect(await noSideScroll(page)).toBe(true);

  await page.getByRole("link", { name: "Voir tout le journal" }).click();
  await expect(page).toHaveURL(/\/admin\/revenus\/journal\?logement=/);
  const batch = page.getByTestId("journal-batch").filter({ hasText: "Test e2e : congrès" }).first();
  await expect(batch).toContainText(/4\s321\sMAD/);
  await batch.getByRole("button", { name: "Annuler" }).click();
  // Undone: the batch can't be undone again (its button goes), and an « Annulation » batch is on top.
  await expect(batch.getByRole("button", { name: "Annuler" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("journal-batch").filter({ hasText: "Test e2e : congrès" }).first()).toContainText("annulé");
  await expect(page.getByTestId("journal-batch").first()).toContainText("Annulation");
  expect(await noSideScroll(page)).toBe(true);
  await audit(page, "/admin/revenus/journal");
});
