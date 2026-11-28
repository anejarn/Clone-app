import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { DEMO_GUIDE_TOKENS, DEMO_PASSWORD, DEMO_TOTP_SECRET } from "../../prisma/fixtures";
import { totpCode } from "../support/totp";
import { expect, test } from "./fixtures";

/**
 * Lot 9b-9c on the demo data: the guide's proposals of the moment (« ventes au bon moment ») and a link that preselects a
 * service; the guest's review from the guide of the stay that ended yesterday (Spanish); the associés' pages
 * (Ventes au bon moment, Avis with a reply from a template, Voyageurs signalés and the warning on the booking's page);
 * an agent finds none of them.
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

test("the guide of the stay in progress proposes the moment's services; a message's link opens the service's form", async ({ page }) => {
  await page.goto(`/guide/${DEMO_GUIDE_TOKENS.current}`);
  await expect(page.getByTestId("guide-proposals-teaser")).toBeVisible();
  const proposals = page.getByTestId("guide-proposals");
  await expect(proposals).toContainText("Excursion dans la vallée de l'Ourika");
  await proposals.getByRole("button", { name: /Réserver — Excursion dans la vallée de l'Ourika/ }).click();
  const form = page.getByTestId("service-request-form");
  await expect(form).toBeVisible();
  await expect(form.locator('input[name="offre"]')).toHaveValue("arrivee");
  await expect(form.locator('input[name="via"]')).toHaveValue("guide");

  await page.goto(`/guide/${DEMO_GUIDE_TOKENS.current}?service=svc_demo_hammam&offre=arrivee#services`);
  const preselected = page.locator("#service-svc_demo_hammam").getByTestId("service-request-form");
  await expect(preselected).toBeVisible();
  await expect(preselected.locator('input[name="via"]')).toHaveValue("message");
});

test("after the departure the guest leaves a review from the guide, in their language", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one review per stay: once");
  await page.goto(`/guide/${DEMO_GUIDE_TOKENS.past}`);
  const section = page.getByTestId("guide-review");
  await expect(section).toContainText("Su estancia ha terminado");
  const results = await new AxeBuilder({ page }).include('[data-testid="guide-review"]').analyze();
  expect(results.violations).toEqual([]);
  await section.getByRole("button", { name: "Enviar mi opinión" }).click();
  await expect(section.getByRole("alert")).toContainText("Revise los campos indicados.");
  await section.getByRole("radio", { name: "4 de 5 — Muy bien" }).check({ force: true });
  await section.getByLabel("Su comentario (opcional)").fill("Muy bonito y tranquilo.");
  await section.getByRole("button", { name: "Enviar mi opinión" }).click();
  // The page is refreshed by the server: the review given replaces the form.
  await expect(page.getByTestId("guide-review-mine")).toContainText("Muy bonito y tranquilo.");
  await page.reload();
  await expect(page.getByTestId("guide-review-mine")).toContainText("Su opinión del");
  await expect(page.getByTestId("review-form")).toHaveCount(0);
});

test("the associés: proposals and conversion, reviews with a reply from a template, the internal list and its warning", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "back-office pages, desktop");
  await signIn(page, "amine@demo.sigma.test", "/admin/conciergerie/propositions");
  await expect(page.getByTestId("upsell-stats-30")).toBeVisible();
  await expect(page.getByTestId("upsell-moment").filter({ hasText: "Le jour de l'arrivée" }).getByLabel("Le jour de l'arrivée")).toBeChecked();
  await page.getByRole("button", { name: "Enregistrer les réglages" }).click();
  await expect(page.getByText("Réglages enregistrés.")).toBeVisible();

  await page.goto("/admin/avis?source=booking");
  const item = page.getByTestId("review-item").filter({ hasText: "Tom (demo)" });
  await expect(item).toBeVisible();
  await item.getByText("Répondre").click();
  await item.getByTestId("reply-template").selectOption("mixed");
  await expect(item.locator('textarea[name="reply"]')).toHaveValue(/Merci Tom pour votre retour/);
  // The AI draft is off by default (tests/e2e/ia.spec.ts turns it on for a while, in parallel).
  await expect(item.getByTestId(/^reply-ai(-disabled)?$/)).toBeVisible();

  await page.goto("/admin/voyageurs-signales");
  await expect(page.getByTestId("guest-flag-notice")).toContainText("Texte provisoire");
  const flag = page.getByTestId("guest-flag").first();
  await expect(flag).toContainText("Règlement intérieur non respecté");
  await flag.getByRole("link").click();
  await expect(page.getByTestId("guest-flag-warning")).toContainText("Voyageur signalé");
  await expect(page.getByTestId("guest-flag-create")).toBeVisible();
});

test("an agent finds none of these pages, nor the warning", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "back-office, desktop");
  await signIn(page, "agent1@demo.sigma.test", "/admin");
  for (const href of ["/admin/conciergerie/propositions", "/admin/avis", "/admin/voyageurs-signales"]) {
    await page.goto(href);
    await expect(page.getByText("Page introuvable")).toBeVisible();
  }
});
