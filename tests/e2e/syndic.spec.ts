import AxeBuilder from "@axe-core/playwright";
import type { Browser, Page, TestInfo } from "@playwright/test";
import { DEMO_COPRO, DEMO_PASSWORD, DEMO_TOTP_SECRET } from "../../prisma/fixtures";
import { totpCode } from "../support/totp";
import { expect, test } from "./fixtures";

/**
 * V2-5, syndic de copropriété, in the browser, on the seeded « Résidence Les Jardins de l'Hivernage (démo) ».
 * Desktop: an associé issues the second provisional call of the year → the demo copropriétaire sees it in their account
 * and their balance; two copropriétaires vote on the convened assembly → the associé closes it → the resolution is
 * adopted for everyone (results computed on the server). Phone: the copropriétaire's portal in Arabic (right to left),
 * no sideways scroll, accessible, and no access to the back-office.
 */

const COPRO = DEMO_COPRO.id;
const NADIA = DEMO_COPRO.owners[0][2]!;
const KARIM = DEMO_COPRO.owners[1][2]!;
const YEAR = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Casablanca", year: "numeric" }).format(Date.now());
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function signInCoowner(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(new RegExp(`/copropriete/${COPRO}$`));
}

async function signInAssocie(page: Page, next: string) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Adresse e-mail").fill("amine@demo.sigma.test");
  await page.getByLabel("Mot de passe").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(totpCode(DEMO_TOTP_SECRET));
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page).toHaveURL(new RegExp(`${next.replace(/[?]/g, "\\?")}$`));
}

test("on a desktop, an associé issues a call and the copropriétaire sees it with their balance", async ({ page, context }, testInfo: TestInfo) => {
  test.skip(testInfo.project.name !== "desktop", "checked on a desktop");
  test.setTimeout(120_000);
  const browser = context.browser() as Browser;
  page.on("dialog", (d) => d.accept());
  await signInAssocie(page, `/admin/syndic/${COPRO}/budget`);
  await expect(page.getByTestId("syndic-budget-status")).toContainText("Voté");
  await page.getByTestId("syndic-issue-2").getByRole("button", { name: `Émettre T2 ${YEAR}` }).click();
  await expect(page.getByTestId("syndic-periods")).toContainText(`T2 ${YEAR} : émis`);
  await page.goto(`/admin/syndic/${COPRO}/appels`);
  await expect(page.getByTestId("syndic-calls")).toContainText(`Provisions T2 ${YEAR}`);

  const c = await browser.newContext({ locale: "fr-FR", viewport: { width: 1280, height: 900 } });
  const p = await c.newPage();
  await signInCoowner(p, KARIM);
  await expect(p.getByTestId("coowner-balance")).toContainText("Reste à payer");
  await p.getByRole("link", { name: "Voir mon compte" }).click();
  const rows = p.getByTestId("coowner-call-row");
  await expect(rows.filter({ hasText: `Provisions T2 ${YEAR}` })).toHaveCount(1);
  await expect(rows.filter({ hasText: `Provisions T1 ${YEAR}` })).toHaveAttribute("data-state", "PAID");
  await expect(p.getByTestId("coowner-account-balance")).toContainText("MAD");
  // Never another copropriétaire's account or the back-office.
  await p.goto("/admin/syndic");
  await expect(p.getByRole("heading", { name: "Page introuvable" })).toBeVisible();
  await c.close();
});

test("on a desktop, two copropriétaires vote and the associé closes the assembly: the result is computed for all", async ({ page, context }, testInfo: TestInfo) => {
  test.skip(testInfo.project.name !== "desktop", "checked on a desktop");
  test.setTimeout(150_000);
  const browser = context.browser() as Browser;
  for (const email of [NADIA, KARIM]) {
    const c = await browser.newContext({ locale: "fr-FR", viewport: { width: 1280, height: 900 } });
    const p = await c.newPage();
    p.on("dialog", (d) => d.accept());
    await signInCoowner(p, email);
    await p.getByRole("link", { name: `Assemblée générale ordinaire ${YEAR}` }).click();
    await expect(p.getByTestId("coowner-vote-state")).toHaveText("Le vote est ouvert.");
    const first = p.locator('[data-testid="coowner-resolution"][data-position="1"]');
    const form = first.getByTestId("coowner-vote-form").first();
    await form.getByLabel("Pour").check();
    await form.getByRole("button", { name: "Voter" }).click();
    await expect(first.getByTestId("coowner-my-vote").first()).toContainText("Votre vote : Pour");
    await c.close();
  }

  page.on("dialog", (d) => d.accept());
  await signInAssocie(page, `/admin/syndic/${COPRO}/assemblees`);
  await page.getByRole("link", { name: new RegExp(`Assemblée générale ordinaire ${YEAR}`) }).click();
  const r1 = page.locator('[data-testid="syndic-resolution"][data-position="1"]');
  await expect(r1.getByTestId("syndic-live")).toContainText("pour 185");
  await page.getByRole("button", { name: "Clore le vote et calculer les résultats" }).click();
  await expect(r1.getByTestId("syndic-result")).toContainText("Résultat : adoptée");
  await expect(page.getByTestId("syndic-minutes")).toBeVisible();

  const c = await browser.newContext({ locale: "fr-FR", viewport: { width: 1280, height: 900 } });
  const p = await c.newPage();
  await signInCoowner(p, KARIM);
  await p.goto(`/copropriete/${COPRO}/assemblees`);
  await p.getByRole("link", { name: new RegExp(`Assemblée générale ordinaire ${YEAR}`) }).click();
  await expect(p.locator('[data-testid="coowner-resolution"][data-position="1"]').getByTestId("coowner-result")).toContainText("Adoptée");
  const pv = await p.request.get(`/copropriete/${COPRO}/assemblees/${p.url().split("/").pop()}/pv`);
  expect(pv.status()).toBe(200);
  expect(pv.headers()["content-type"]).toBe("application/pdf");
  await c.close();
});

test("on a phone, the copropriétaire's portal in Arabic: right to left, no sideways scroll, accessible", async ({ page }, testInfo: TestInfo) => {
  test.skip(testInfo.project.name !== "mobile", "checked on a phone");
  test.setTimeout(90_000);
  await signInCoowner(page, NADIA);
  await page.getByRole("link", { name: "ع العربية" }).click();
  const portal = page.getByTestId("coowner-portal");
  await expect(portal).toHaveAttribute("dir", "rtl");
  await expect(portal).toHaveAttribute("lang", "ar");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("مرحبًا");
  await expect(page.getByTestId("coowner-balance")).toContainText("رصيدي");
  expect(await noSideScroll(page)).toBe(true);
  // The council member sees the names behind the impayés (the copropriété allows it).
  await expect(page.getByTestId("coowner-arrears-names")).toContainText("Hassan Idrissi");
  for (const path of ["compte", "depenses", "tickets", "assemblees"]) {
    await page.goto(`/copropriete/${COPRO}/${path}`);
    await expect(page.getByTestId("coowner-portal")).toHaveAttribute("dir", "rtl");
    expect(await noSideScroll(page), path).toBe(true);
  }
  await page.goto(`/copropriete/${COPRO}`);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  for (const path of ["/admin", "/admin/syndic", "/proprietaire", "/partenaire"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Page introuvable" }), path).toBeVisible();
  }
});
