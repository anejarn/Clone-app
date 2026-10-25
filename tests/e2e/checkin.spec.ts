import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { DEMO_PASSWORD, DEMO_TOTP_SECRET } from "../../prisma/fixtures";
import { totpCode } from "../support/totp";
import { expect, stayDays, test } from "./fixtures";

/**
 * Online check-in before arrival (Lot 9a), on a phone: an associé types a stay to come and creates its guide link; the
 * guest opens the check-in from the guide (no account), in English, fills in their fiche, photographs their passport
 * (an image upload), gives an arrival time, signs the house rules and sends it; the associé sees it « Reçu — à
 * vérifier » in Déclarations and validates it; the guest's page is then locked. Phone only (the mobile project), on
 * its own seeded home, bookings from day 640.
 */

const HOME = "1047";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

async function signIn(page: Page, next: string) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Adresse e-mail").fill("amine@demo.sigma.test");
  await page.getByLabel("Mot de passe").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(totpCode(DEMO_TOTP_SECRET));
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page).toHaveURL(new RegExp(`${next.replace(/[/?]/g, "\\$&")}$`));
}

const field = (page: Page, label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true });
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("a guest does the online check-in on a phone with a passport photo; an associé validates it", async ({ page, browser }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone flow");
  test.setTimeout(120_000);
  const d = stayDays(testInfo, 640);
  const surname = `CHECKIN${String(Date.now()).slice(-6)}`;

  // The associé: a stay to come for one adult, and its guide link.
  await signIn(page, "/admin/reservations/nouvelle");
  await field(page, "Bien").selectOption(HOME);
  await field(page, "Arrivée").fill(d(0));
  await field(page, "Départ").fill(d(3));
  await field(page, "Adultes").fill("1");
  await field(page, "Nom du voyageur").fill("Emma Stone-Test");
  await field(page, "Téléphone").fill("+44 7700 900000");
  await field(page, "Reçue par").selectOption("WHATSAPP");
  await page.getByRole("button", { name: "Enregistrer la réservation" }).click();
  await expect(page).toHaveURL(/\/admin\/reservations\/[^/?]+\?cree=directe$/);
  const bookingId = new URL(page.url()).pathname.split("/").pop()!;
  await expect(page.getByTestId("booking-checkin")).toContainText("Non commencé");
  const card = page.getByTestId("guide-link-card");
  await card.getByRole("button", { name: "Créer le lien du guide" }).click();
  await expect(card.getByText("Lien du guide créé.")).toBeVisible();
  const link = await card.getByTestId("guide-link").inputValue();

  // The guest, on their own phone (no session): from the guide to the check-in.
  const phone = await browser.newContext({ ...testInfo.project.use, locale: "en-GB" });
  const g = await phone.newPage();
  await g.goto(`${link}?lang=en`);
  const section = g.getByTestId("guide-checkin");
  await expect(section).toHaveAttribute("data-status", "NOT_STARTED");
  await section.getByRole("link", { name: "Do my check-in" }).click();
  await expect(g).toHaveURL(/\/enregistrement\?lang=en$/);
  await expect(g.getByRole("heading", { level: 1, name: "Online check-in" })).toBeVisible();
  await expect(g.getByTestId("checkin-privacy")).toContainText("DGSN");

  const fiche = g.getByTestId("checkin-fiche-form");
  await fiche.getByLabel("Surname", { exact: true }).fill(surname);
  await fiche.getByLabel("First name(s)", { exact: true }).fill("Emma");
  await fiche.getByLabel("Sex", { exact: true }).selectOption("F");
  await fiche.getByLabel("Date of birth", { exact: true }).fill("1991-06-15");
  await fiche.getByLabel("Nationality", { exact: true }).selectOption("GB");
  await fiche.getByLabel("Document type", { exact: true }).selectOption("PASSPORT");
  await fiche.getByLabel("Document number", { exact: true }).fill("E2E123456");
  await fiche.getByLabel("Photo of the ID document", { exact: true }).setInputFiles({ name: "passport.png", mimeType: "image/png", buffer: PNG });
  await fiche.getByRole("button", { name: "Save the traveller" }).click();
  await expect(g.getByText("Traveller saved.")).toBeVisible();
  const row = g.getByTestId("checkin-fiche");
  await expect(row).toContainText(`${surname} Emma`);
  await expect(row.getByTestId("checkin-fiche-photos")).toHaveText("1 photo(s) of the document");
  expect(await noSideScroll(g)).toBe(true);

  const send = g.getByTestId("checkin-submit-form");
  await send.getByLabel("Estimated arrival time").fill("19:30");
  await send.getByLabel("I have read and accept the house rules", { exact: false }).check();
  await send.getByLabel("Your full name (stands as your signature)").fill("Emma Stone-Test");
  await send.getByRole("button", { name: "Send my check-in" }).click();
  await expect(g.getByTestId("checkin-sent")).toContainText("Thank you!");
  await expect(g.getByTestId("guest-checkin")).toHaveAttribute("data-status", "SUBMITTED");
  const { violations } = await new AxeBuilder({ page: g }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);

  // The associé: received, to check, then validated.
  await page.goto("/admin/declarations");
  await expect(page.getByTestId("checkins-to-review").locator(`[data-booking="${bookingId}"]`)).toContainText("Reçu — à vérifier");
  await page.goto(`/admin/declarations/${bookingId}`);
  const checkin = page.getByTestId("checkin-card");
  await expect(checkin.getByTestId("checkin-status")).toHaveText("Reçu — à vérifier");
  await expect(checkin.getByTestId("checkin-arrival")).toHaveText("19:30");
  await expect(page.getByTestId("traveler-pending-review")).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await checkin.getByRole("button", { name: "Valider l'enregistrement" }).click();
  // The page re-renders validated (the button gives way to who validated and when).
  await expect(page.getByTestId("checkin-card").getByTestId("checkin-status")).toHaveText("Validé");
  await expect(page.getByTestId("checkin-card")).toContainText("Validé le");
  await expect(page.getByTestId("traveler-pending-review")).toHaveCount(0);

  // The guest's page is locked now.
  await g.reload();
  await expect(g.getByTestId("guest-checkin")).toHaveAttribute("data-phase", "VALIDATED");
  await expect(g.getByTestId("checkin-locked")).toContainText("checked by the team");
  await expect(g.getByTestId("checkin-fiche-form")).toHaveCount(0);
  await phone.close();
});
