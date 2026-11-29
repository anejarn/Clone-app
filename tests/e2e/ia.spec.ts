import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { DEMO_PASSWORD, DEMO_TOTP_SECRET } from "../../prisma/fixtures";
import { totpCode } from "../support/totp";
import { expect, test } from "./fixtures";

/**
 * Lot 13 in the browser, with the local AI simulation (AI_PROVIDER=mock in playwright.config.ts: nothing leaves the
 * server): an associé reads the transfer notice, turns two features on, gets listing drafts and rejects them, gets a
 * review reply draft into the form (not saved), sees the journal, and turns everything off again.
 */

async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(totpCode(DEMO_TOTP_SECRET));
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page).toHaveURL(new RegExp(`${next.replace(/[/?]/g, "\\$&")}$`));
}

async function audit(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), label).toEqual([]);
}

test("an associé turns the AI on, reviews its drafts, and turns it off", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "back-office pages, desktop (one run: the settings are the organization's)");
  await signIn(page, "amine@demo.sigma.test", "/admin/parametres/ia");
  await expect(page.getByTestId("ai-mock-banner")).toBeVisible();
  await expect(page.getByTestId("ai-transfer-notice")).toContainText("Chine");
  await audit(page, "/admin/parametres/ia");
  const settings = page.getByTestId("ai-settings-form");
  await settings.getByLabel(/J'ai lu la notice/).check();
  await settings.getByLabel("Rédaction et traduction des annonces").check();
  await settings.getByLabel("Brouillons de réponse aux avis").check();
  await settings.getByRole("button", { name: "Enregistrer les réglages" }).click();
  await expect(page.getByText("Réglages de l'IA enregistrés.")).toBeVisible();

  // Listing texts: a draft in English, to review.
  await page.goto("/admin/biens");
  const href = await page.locator('main a[href^="/admin/biens/"]:not([href="/admin/biens/nouveau"]):not([href="/admin/biens/guide-commun"])').first().getAttribute("href");
  await page.goto(`${href!.replace(/\/$/, "")}/textes`);
  await expect(page.getByRole("link", { name: "Textes (IA)" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: "Proposer les textes" }).click();
  await expect(page.getByText(/1 brouillon à relire/)).toBeVisible();
  const draft = page.getByTestId("ai-listing-draft").filter({ hasText: "Anglais" }).first();
  await expect(draft.getByLabel("Titre")).toHaveValue(/\[Simulation en\]/);
  await audit(page, "textes (IA) du logement, brouillon à relire");
  // Rejected: the demo home's texts don't change for the other suites.
  await draft.getByRole("button", { name: "Rejeter" }).click();
  // Decided, it leaves « À relire ».
  await expect(page.getByTestId("ai-listing-draft")).toHaveCount(0);
  await expect(page.getByText("Aucun brouillon à relire.")).toBeVisible();

  // Review reply: the draft fills the field; the associé would still save it.
  await page.goto("/admin/avis?source=booking");
  const item = page.getByTestId("review-item").filter({ hasText: "Tom (demo)" });
  await item.getByText(/^(Répondre|Modifier la réponse)$/).click();
  await item.getByTestId("reply-ai").click();
  await expect(item.locator('textarea[name="reply"]')).toHaveValue(/\[Simulation\]/);
  await audit(page, "/admin/avis avec un brouillon de réponse");

  // The journal: who, what, tokens, cost; then everything off again.
  await page.goto("/admin/parametres/ia");
  await expect(page.getByTestId("ai-journal")).toContainText("Réponses aux avis");
  await expect(page.getByTestId("ai-journal")).toContainText("Textes d'annonces");
  await audit(page, "journal de l'IA");
  await settings.getByLabel("Rédaction et traduction des annonces").uncheck();
  await settings.getByLabel("Brouillons de réponse aux avis").uncheck();
  await settings.getByRole("button", { name: "Enregistrer les réglages" }).click();
  await expect(page.getByText("Réglages de l'IA enregistrés.")).toBeVisible();
});
