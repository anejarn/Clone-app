import type { Browser, Page } from "@playwright/test";
import { DEMO_COPRO, DEMO_PASSWORD, DEMO_TOTP_SECRET } from "../../prisma/fixtures";
import { totpCode } from "../support/totp";
import { expect, test } from "./fixtures";

/**
 * Rondes de sécurité, in the browser, on the seeded copropriété: an associé adds a checkpoint and gets its QR code;
 * a guard (agent) opens the code's page on a phone that gives its position and records the passage; the associé reads
 * it in the journal, « sur place ».
 */

const COPRO = DEMO_COPRO.id;
const POINT = `Entrée e2e ${Date.now()}`;

async function signIn(browser: Browser, email: string, extra: Parameters<Browser["newContext"]>[0] = {}): Promise<Page> {
  const c = await browser.newContext({ locale: "fr-FR", viewport: { width: 1280, height: 900 }, ...extra });
  const page = await c.newPage();
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(totpCode(DEMO_TOTP_SECRET));
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page).toHaveURL(/\/admin/);
  return page;
}

test("on a desktop, an associé adds a checkpoint; a guard scans it with their position; the passage is in the journal", async ({ browser }, info) => {
  test.skip(info.project.name !== "desktop", "one run is enough: the data is shared");
  const admin = await signIn(browser, "amine@demo.sigma.test");
  await admin.goto(`/admin/syndic/${COPRO}/rondes`);
  await admin.getByLabel(/Nom du point/).fill(POINT);
  await admin.getByRole("button", { name: "Ajouter un point de passage" }).click();
  const card = admin.getByTestId("patrol-point").filter({ hasText: POINT });
  await expect(card).toBeVisible();
  await expect(card.getByTestId("patrol-qr").locator("svg")).toBeVisible();
  await expect(card).toContainText("Aucun passage enregistré");
  const link = await card.getByTestId("patrol-link").getAttribute("href");
  expect(link).toMatch(/\/admin\/rondes\/[A-Za-z0-9_-]{20,}$/);
  if (process.env.SHOT) await admin.screenshot({ path: `${process.env.SHOT}/rondes-admin.png`, fullPage: true });

  // The guard's phone gives its position.
  const guard = await signIn(browser, "agent1@demo.sigma.test", { viewport: { width: 390, height: 800 }, permissions: ["geolocation"], geolocation: { latitude: 31.6295, longitude: -7.9811, accuracy: 9 } });
  await guard.goto(new URL(link!).pathname);
  await expect(guard.getByRole("heading", { name: POINT })).toBeVisible();
  await guard.getByLabel(/Remarque/).fill("RAS");
  await guard.getByRole("button", { name: "Enregistrer mon passage" }).click();
  await expect(guard.getByTestId("patrol-recorded")).toContainText(/Passage enregistré à \d{2}:\d{2}\./);
  if (process.env.SHOT) await guard.screenshot({ path: `${process.env.SHOT}/rondes-agent.png`, fullPage: true });
  await guard.goto("/admin/rondes");
  await expect(guard.getByTestId("patrol-journal")).toContainText(POINT);
  // An unknown code says so.
  await guard.goto("/admin/rondes/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
  await expect(guard.getByTestId("patrol-unknown")).toBeVisible();

  await admin.reload();
  const row = admin.getByTestId("patrol-row").filter({ hasText: POINT });
  await expect(row).toContainText("RAS");
  await expect(row.locator("[data-presence]")).toHaveAttribute("data-presence", "on-site");
  await expect(admin.getByTestId("patrol-point").filter({ hasText: POINT })).toContainText("position connue");
  if (process.env.SHOT) await admin.screenshot({ path: `${process.env.SHOT}/rondes-journal.png`, fullPage: true });
});
