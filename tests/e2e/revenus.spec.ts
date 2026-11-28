import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { DEMO_PASSWORD, DEMO_TOTP_SECRET } from "../../prisma/fixtures";
import { totpCode } from "../support/totp";
import { expect, test } from "./fixtures";

/**
 * Lot 12 in the browser, desktop and phone, on the demo data: an associé recomputes the suggestions of a managed home
 * (desktop the first, phone the second: the projects share the database), reads the reasons, refuses one (no price
 * changes, so nothing else in the suite moves), sees the monthly report and the calendar of events; an agent has no
 * Revenus.
 */

async function audit(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), label).toEqual([]);
}

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(totpCode(DEMO_TOTP_SECRET));
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page).toHaveURL(new RegExp(`${next.replace(/[/?]/g, "\\$&")}$`));
}

test("an associé validates the price suggestions of a home", async ({ page }, info) => {
  await signIn(page, "amine@demo.sigma.test", "/admin/revenus");
  const homes = page.getByTestId("revenue-home").filter({ hasText: "Suggestions à valider" });
  await expect(homes).toHaveCount(2);
  await expect(page.getByTestId("revenue-homes")).toContainText("Automatique");
  expect(await noSideScroll(page)).toBe(true);
  await audit(page, "/admin/revenus");

  await homes
    .nth(info.project.name === "mobile" ? 1 : 0)
    .getByRole("link")
    .click();
  await expect(page.getByRole("heading", { name: "Suggestions à valider" })).toBeVisible();
  await page.getByTestId("refresh-home").getByRole("button", { name: "Recalculer les suggestions" }).click();
  await expect(page.getByTestId("refresh-home").getByRole("status")).toContainText("Suggestions recalculées");
  const rows = page.getByTestId("suggestion");
  await expect(rows.first()).toBeVisible();
  // Tonight is last minute (unless booked): every row has a reason.
  await expect(rows.first()).toContainText(/Dernière minute|Remplissage|Événement|isolée|plancher|plafond/);
  const count = await rows.count();
  await rows.first().getByRole("checkbox").check();
  await page.getByRole("button", { name: "Refuser la sélection" }).click();
  await expect(page.getByTestId("suggestions-form").getByRole("status")).toContainText("1 suggestion refusée");
  await expect(rows).toHaveCount(count - 1);
  await expect(page.getByTestId("revenue-report").getByTestId("report-row")).toHaveCount(6);
  expect(await noSideScroll(page)).toBe(true);
  await audit(page, "revenus du logement");

  await page.goto("/admin/revenus/evenements");
  await expect(page.getByTestId("revenue-events")).toContainText("Ramadan");
  await expect(page.getByTestId("revenue-event").filter({ hasText: "Ramadan" })).toContainText("à vérifier");
  expect(await noSideScroll(page)).toBe(true);
  await audit(page, "/admin/revenus/evenements");
});

test("an agent has no Revenus", async ({ page }) => {
  await signIn(page, "agent1@demo.sigma.test", "/admin/ma-journee");
  await page.goto("/admin/revenus");
  await expect(page.getByText("Page introuvable")).toBeVisible();
});
