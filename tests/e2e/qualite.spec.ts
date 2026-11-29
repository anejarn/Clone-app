import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { DEMO_PASSWORD, DEMO_TOTP_SECRET } from "../../prisma/fixtures";
import { totpCode } from "../support/totp";
import { expect, test } from "./fixtures";

/**
 * Lot 11 in the browser, desktop and phone, read-only on the demo data (both projects share it): an associé sees the
 * quality alerts and a home's quality sheet and downloads its compliance certificate; Hassan Benjelloun sees his
 * mandates, the expense waiting for his approval and his vault; an agent has Inspections and Stocks, not Qualité.
 */

async function audit(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), label).toEqual([]);
}

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function signIn(page: Page, email: string, next: string, totp = false) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  if (totp) {
    await page.getByLabel("Code à 6 chiffres").fill(totpCode(DEMO_TOTP_SECRET));
    await page.getByRole("button", { name: "Valider" }).click();
  }
  await expect(page).toHaveURL(new RegExp(`${next.replace(/[/?]/g, "\\$&")}$`));
}

test("an associé sees the quality alerts, a home's sheet and its compliance certificate", async ({ page }) => {
  await signIn(page, "amine@demo.sigma.test", "/admin/qualite", true);
  const alerts = page.getByTestId("quality-alerts");
  await expect(alerts).toContainText("Savon d'accueil");
  await expect(alerts).toContainText("Dépense en attente du propriétaire");
  await expect(alerts).toContainText("Score qualité de");
  await expect(page.getByTestId("mandates")).toContainText("Gestion à distance");
  expect(await noSideScroll(page)).toBe(true);
  await audit(page, "/admin/qualite");
  await alerts.getByRole("link").first().click();
  await expect(page.getByTestId("rooms")).toContainText("Salle de bain");
  await expect(page.getByTestId("mandate-section")).toContainText("Gestion complète");
  const href = await page.getByRole("link", { name: "Certificat de conformité (PDF)" }).getAttribute("href");
  const pdf = await page.request.get(href!);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect(await noSideScroll(page)).toBe(true);
  await audit(page, "fiche qualité");
});

test("the owner sees his mandates, the expense waiting for his approval and his vault", async ({ page }) => {
  await signIn(page, "hassan.benjelloun@demo.sigma.test", "/proprietaire/mandat");
  await expect(page.getByTestId("owner-mandates")).toContainText("Gestion complète");
  await expect(page.getByTestId("owner-approvals")).toContainText("Remplacement de la résistance du chauffe-eau");
  await expect(page.getByRole("button", { name: "Valider" })).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
  await audit(page, "/proprietaire/mandat");
  await page.getByRole("link", { name: "Documents" }).click();
  await expect(page.getByTestId("owner-certificates")).toContainText("Certificat de conformité");
  await expect(page.getByRole("heading", { name: "Ajouter un document" })).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
  await audit(page, "/proprietaire/documents");
});

test("an agent has Inspections and Stocks, not Qualité", async ({ page }) => {
  await signIn(page, "agent1@demo.sigma.test", "/admin/stocks", true);
  await expect(page.getByTestId("stocks")).toContainText("à réapprovisionner");
  await audit(page, "/admin/stocks");
  await page.goto("/admin/inspections");
  await expect(page.getByRole("button", { name: "Commencer l'inspection" })).toBeVisible();
  await audit(page, "/admin/inspections");
  await page.goto("/admin/qualite");
  await expect(page.getByText("Page introuvable")).toBeVisible();
});
