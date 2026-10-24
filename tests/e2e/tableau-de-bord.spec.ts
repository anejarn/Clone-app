import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { DEMO_PASSWORD, DEMO_TOTP_SECRET } from "../../prisma/fixtures";
import { totpCode } from "../support/totp";
import { expect, test } from "./fixtures";

/**
 * The Sigma dashboard's indicators (Lot 8b), desktop and phone: an associé reads occupancy, ADR, RevPAR, revenue by
 * source and the reviews on /admin, changes the period (last month, custom dates, invalid dates), filters on one home;
 * an agent's dashboard has none of it. Read-only on the seeded data.
 */

async function signIn(page: Page, email: string) {
  await page.goto("/login?next=%2Fadmin");
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(totpCode(DEMO_TOTP_SECRET));
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

async function audit(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), label).toEqual([]);
}

const ddmmyyyy = /\d{2}\/\d{2}\/\d{4}/;

test("an associé reads the indicators, changes the period and filters on a home", async ({ page }) => {
  await signIn(page, "amine@demo.sigma.test");
  const box = page.getByTestId("dashboard-indicators");
  await expect(box.getByRole("heading", { name: "Indicateurs" })).toBeVisible();
  // This month by default, dates JJ/MM/AAAA.
  await expect(page.getByTestId("indicators-period")).toContainText("Ce mois-ci");
  await expect(page.getByTestId("indicators-period")).toContainText(ddmmyyyy);
  await expect(page.getByTestId("kpi-occupancy").locator("[data-value]")).toHaveText(/^(\d+,\d\s%|—)$/);
  await expect(page.getByTestId("kpi-revpar").locator("[data-value]")).toHaveText(/MAD|—/);
  await expect(page.getByTestId("kpi-adr")).toContainText("Prix moyen par nuit");
  const sources = page.getByTestId("revenue-by-source");
  for (const s of ["Directe", "Airbnb", "Booking.com", "Agoda", "Trip.com"]) await expect(sources.getByRole("cell", { name: s, exact: true })).toBeVisible();
  // The seeded reviews are older than this month or not: either a mean out of 5 or the empty state, and the all-time line.
  await expect(page.getByTestId("reviews-summary")).toContainText(/\/ 5|Aucun avis sur la période/);
  await expect(page.getByTestId("reviews-summary")).toContainText("Depuis l'ouverture");
  // The day-to-day alerts are still there, with the new ones.
  await expect(page.getByTestId("count-late-cleanings")).toBeVisible();
  await expect(page.getByTestId("count-messages-to-send")).toBeVisible();
  await expect(page.getByTestId("count-licenses")).toBeVisible();
  await audit(page, "dashboard with indicators");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Last month.
  await page.getByRole("combobox", { name: "Période" }).selectOption("mois-precedent");
  await page.getByRole("button", { name: "Afficher" }).click();
  await expect(page).toHaveURL(/periode=mois-precedent/);
  await expect(page.getByTestId("indicators-period")).toContainText("Le mois dernier");

  // Custom dates, then dates the wrong way round.
  await page.getByRole("combobox", { name: "Période" }).selectOption("personnalisee");
  await page.getByLabel("Du (dates choisies)").fill("2026-01-01");
  await page.getByLabel("Au (inclus)").fill("2026-01-31");
  await page.getByRole("button", { name: "Afficher" }).click();
  await expect(page.getByTestId("indicators-period")).toContainText("du 01/01/2026 au 31/01/2026 (31 nuits)");
  await page.getByLabel("Du (dates choisies)").fill("2026-02-10");
  await page.getByLabel("Au (inclus)").fill("2026-02-01");
  await page.getByRole("button", { name: "Afficher" }).click();
  await expect(page.getByTestId("period-error")).toContainText("La date de fin est avant la date de début.");
  await expect(page.getByTestId("indicators-period")).toContainText("Ce mois-ci");

  // One home: the period line names it, the « par bien » table goes.
  await page.getByRole("combobox", { name: "Période" }).selectOption("annee");
  const home = page.getByRole("combobox", { name: "Bien", exact: true });
  const option = home.locator("option").nth(1);
  const title = (await option.textContent())!.trim();
  await home.selectOption({ index: 1 });
  await page.getByRole("button", { name: "Afficher" }).click();
  await expect(page).toHaveURL(/bien=/);
  await expect(page.getByTestId("indicators-period")).toContainText(title);
  await expect(page.getByTestId("indicators-by-listing")).toHaveCount(0);
  await audit(page, "dashboard filtered on one home");
});

test("an agent's dashboard shows no indicator", async ({ page }) => {
  await signIn(page, "agent1@demo.sigma.test");
  await expect(page.getByRole("heading", { level: 1, name: "Tableau de bord" })).toBeVisible();
  await expect(page.getByTestId("count-tasks-today")).toBeVisible();
  await expect(page.getByTestId("dashboard-indicators")).toHaveCount(0);
  await expect(page.getByTestId("count-late-cleanings")).toHaveCount(0);
  await expect(page.getByTestId("count-messages-to-send")).toHaveCount(0);
  await page.goto("/admin?periode=annee");
  await expect(page.getByText("Revenu d'hébergement")).toHaveCount(0);
  expect((await page.request.get("/api/admin/dashboard/indicateurs")).status()).toBe(403);
});
