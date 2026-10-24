import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { DEMO_MESSAGING_REF, DEMO_PASSWORD, DEMO_TOTP_SECRET } from "../../prisma/fixtures";
import { totpCode } from "../support/totp";
import { expect, test } from "./fixtures";

/**
 * Messagerie (Lot 8) in the browser, on a desktop: an associé opens the inbox, finds the Airbnb guest's message of the
 * seeded stay arriving tomorrow threaded to its booking, answers it on Airbnb (« Copier », then « Marquer envoyé ») and
 * on WhatsApp (wa.me link), finds the stay's J-1 message waiting in « À envoyer » and marks it sent, and edits a
 * template. No provider is chosen: nothing leaves the server.
 */

async function signIn(page: Page, next: string) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Adresse e-mail").fill("amine@demo.sigma.test");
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

test("an associé answers a platform message, sends the J-1 message by hand and edits a template", async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the inbox is checked on a desktop");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page, "/admin/messagerie");

  // The inbox: the seeded Airbnb guest's message, unread, threaded to the stay.
  const row = page.getByTestId("conversation-row").filter({ hasText: "Elena DEMO-Messagerie" });
  await expect(row).toContainText("Airbnb");
  await expect(row).toContainText("1 non lu");
  await audit(page, "inbox");
  await row.getByRole("link", { name: "Elena DEMO-Messagerie" }).click();
  await expect(page.getByTestId("conversation-booking")).toContainText(`Réf. ${DEMO_MESSAGING_REF}`);
  const incoming = page.getByTestId("message").filter({ hasText: "¿podemos llegar hacia las 13:00?" });
  await expect(incoming).toHaveAttribute("data-channel", "AIRBNB");
  await audit(page, "conversation");

  // Answer on Airbnb: no official API, the page says so; copy, then mark sent.
  const composer = page.getByTestId("composer");
  await expect(composer.getByLabel("Canal")).toHaveValue("AIRBNB");
  await expect(composer.getByTestId("delivery-route")).toContainText("API officielle requise (V3-8)");
  await composer.getByLabel("Message", { exact: true }).fill("¡Claro! Les esperamos a las 13:00.");
  await composer.getByRole("button", { name: "Envoyer" }).click();
  const reply = page.getByTestId("message").filter({ hasText: "¡Claro! Les esperamos a las 13:00." });
  await expect(reply).toHaveAttribute("data-delivery", "MANUAL");
  await reply.getByTestId("copy-message").click();
  await expect(reply.getByTestId("copy-message")).toHaveText("Copié");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("¡Claro! Les esperamos a las 13:00.");
  await reply.getByTestId("mark-sent").click();
  await expect(reply).toHaveAttribute("data-delivery", "SENT");

  // On WhatsApp: the wa.me link carries the guest's number and the text.
  await composer.getByLabel("Canal").selectOption("WHATSAPP");
  await expect(composer.getByTestId("delivery-route")).toContainText("aucun fournisseur WhatsApp");
  await composer.getByLabel("Message", { exact: true }).fill("Hola Elena, todo listo.");
  await composer.getByRole("button", { name: "Envoyer" }).click();
  const wa = page.getByTestId("message").filter({ hasText: "Hola Elena, todo listo." });
  await expect(wa.getByTestId("open-whatsapp")).toHaveAttribute("href", "https://wa.me/34600000042?text=Hola%20Elena%2C%20todo%20listo.");
  await wa.getByTestId("mark-sent").click();
  await expect(wa).toHaveAttribute("data-delivery", "SENT");

  // « À envoyer »: the stay's J-1 message, in Spanish, with the guide link and never a code.
  await page.goto("/admin/messagerie/a-envoyer");
  const j1 = page.getByTestId("to-send").filter({ hasText: "Elena DEMO-Messagerie" }).and(page.locator('[data-trigger="BEFORE_ARRIVAL_1D"]'));
  await expect(j1).toHaveCount(1);
  await expect(j1.getByTestId("to-send-text")).toContainText("Le esperamos mañana");
  await expect(j1.getByTestId("to-send-text")).toContainText("/guide/");
  await audit(page, "to send");
  await j1.getByTestId("copy-message").click();
  await j1.getByTestId("mark-sent").click();
  await expect(j1).toHaveCount(0);

  // Templates: the J-1 template, edited.
  await page.goto("/admin/messagerie/modeles");
  await page.getByTestId("auto-template").filter({ hasText: "La veille de l'arrivée (J-1)" }).getByRole("link", { name: "Modifier" }).click();
  const f = page.getByTestId("template-form");
  await f.getByLabel("Heure d'envoi (heure de Marrakech)").fill("09:30");
  await f.getByRole("button", { name: "Enregistrer le modèle" }).click();
  await expect(f.getByRole("status")).toHaveText("Modèle enregistré.");
  await page.goto("/admin/messagerie/modeles");
  await expect(page.getByTestId("auto-template").filter({ hasText: "La veille de l'arrivée (J-1)" })).toContainText("à 09:30");
});
