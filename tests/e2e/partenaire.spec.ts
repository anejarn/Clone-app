import AxeBuilder from "@axe-core/playwright";
import type { Browser, Page, TestInfo } from "@playwright/test";
import { DEMO_GUIDE_TOKENS, DEMO_PARTNER_LOGIN, DEMO_PASSWORD, DEMO_TOTP_SECRET } from "../../prisma/fixtures";
import { totpCode } from "../support/totp";
import { expect, test } from "./fixtures";

/**
 * V2-2, portail partenaires, in the browser. On a desktop: the guest of the seeded stay in progress asks for a hammam
 * from the guide; an associé assigns it in the partner's space (« Transmettre via l'espace partenaire »); the demo
 * hammam partner signs in, lands on /partenaire, finds it to answer — with their amount, never the sale price —,
 * accepts it, confirms it carried out; the associé sees it done, with the partner's actions in the journal; the
 * partner's statement of the month lists it. On a phone: the partner's space in Arabic (right to left), no sideways
 * scroll, and no access to the back-office.
 */

const TZ = "Africa/Casablanca";
const localDay = (n: number) => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.now());
  return new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
};
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function audit(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), label).toEqual([]);
}

async function signInPartner(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill(DEMO_PARTNER_LOGIN.email);
  await page.getByLabel("Mot de passe").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/partenaire$/);
}

test("on a desktop, a request assigned in the partner's space is accepted and confirmed by the partner, and the associé sees it done", async ({ page, context }, testInfo: TestInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the assignment flow is checked on a desktop");
  test.setTimeout(120_000);
  const minute = String(10 + Math.floor(Math.random() * 49)).padStart(2, "0");
  const time = `20:${minute}`;
  const browser = context.browser() as Browser;

  // The guest asks for a hammam for three, tomorrow.
  const guest = await browser.newContext({ locale: "fr-FR", viewport: { width: 1280, height: 900 } });
  const g = await guest.newPage();
  await g.goto(`/guide/${DEMO_GUIDE_TOKENS.current}`);
  const hammam = g.getByTestId("guest-service").filter({ hasText: "Hammam traditionnel et gommage" });
  await hammam.getByRole("button", { name: "Demander — Hammam traditionnel et gommage" }).click();
  const f = hammam.getByTestId("service-request-form");
  await f.getByLabel("Date").fill(localDay(1));
  await f.getByLabel("Heure").fill(time);
  await f.getByLabel("Nombre de personnes").fill("3");
  await f.getByLabel("Votre téléphone (WhatsApp de préférence)").fill("+34 600 000 000");
  await f.getByRole("button", { name: "Envoyer la demande" }).click();
  const sentText = await hammam.getByTestId("service-request-sent").textContent();
  const ref = /Réf\. ([A-Z0-9]{6})/.exec(sentText ?? "")?.[1];
  expect(ref).toBeTruthy();
  await guest.close();

  // The associé assigns it in the partner's space.
  await page.goto(`/login?next=${encodeURIComponent("/admin/conciergerie/demandes?statut=nouvelles")}`);
  await page.getByLabel("Adresse e-mail").fill("amine@demo.sigma.test");
  await page.getByLabel("Mot de passe").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(totpCode(DEMO_TOTP_SECRET));
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page).toHaveURL(/\/admin\/conciergerie\/demandes\?statut=nouvelles$/);
  await page.getByTestId("request-row").filter({ hasText: `Réf. ${ref}` }).getByRole("link").click();
  const portalPanel = page.getByTestId("request-partner-portal");
  await portalPanel.getByRole("button", { name: "Transmettre via l'espace partenaire" }).click();
  await expect(page.getByTestId("request-status").first()).toHaveText("Transmise au partenaire");
  const requestUrl = page.url();

  // The partner signs in and answers from their space.
  const partnerCtx = await browser.newContext({ locale: "fr-FR", viewport: { width: 1280, height: 900 } });
  const p = await partnerCtx.newPage();
  await signInPartner(p);
  const row = p.getByTestId("partner-to-answer").locator(`[data-ref="${ref}"]`);
  await expect(row).toContainText("Hammam traditionnel et gommage");
  await row.getByRole("link").click();
  await expect(p.getByTestId("partner-status")).toHaveText("À répondre");
  // 3 × 330 MAD for the partner; never the sale price (3 × 450), the margin or the guest's phone.
  await expect(p.getByTestId("partner-amount")).toHaveText("990,00 MAD");
  const html = await p.content();
  for (const secret of ["1 350", "1\u202f350", "1\u00a0350", "MAD 1,350", "+34 600 000 000", "Marge"]) expect(html).not.toContain(secret);
  await audit(p, "partner request");
  await p.getByRole("button", { name: "Accepter la demande" }).click();
  await expect(p.getByTestId("partner-status")).toHaveText("Acceptée");
  p.once("dialog", (d) => d.accept());
  await p.getByRole("button", { name: "Confirmer : prestation réalisée" }).click();
  await expect(p.getByTestId("partner-status")).toHaveText("Réalisée");
  await expect(p.getByTestId("partner-paid")).toHaveText("Pas encore payé");

  // Their statement of the month lists it.
  await p.goto(`/partenaire/releves/${localDay(1).slice(0, 7)}`);
  await expect(p.getByTestId("partner-statement-lines")).toContainText(`Réf. ${ref}`);
  await audit(p, "partner statement");
  const download = p.waitForEvent("download");
  await p.getByTestId("partner-statement-download").click();
  expect((await download).suggestedFilename()).toMatch(/^releve-partenaire_\d{4}-\d{2}_Hammam-des-Jardins-demo\.pdf$/);
  await partnerCtx.close();

  // The associé sees it carried out, with the partner's actions in the journal.
  await page.goto(requestUrl);
  await expect(page.getByTestId("request-status").first()).toHaveText("Réalisée");
  await expect(page.getByTestId("audit-rows")).toContainText(`a accepté la demande ${ref} (espace partenaire)`);
  await expect(page.getByTestId("audit-rows")).toContainText(`a confirmé la prestation ${ref} réalisée (espace partenaire)`);
  await expect(page.getByTestId("request-partner-payment")).toContainText("Pas encore payé au partenaire");

  // The partner's page: its access, the month's amounts due, its activity.
  await page.goto(`/admin/conciergerie/gestion/partenaires/${DEMO_PARTNER_LOGIN.partnerId}`);
  const panel = page.getByTestId("partner-portal-admin");
  await expect(panel.getByTestId("partner-accounts")).toContainText(DEMO_PARTNER_LOGIN.email);
  await expect(panel.getByTestId("partner-dues").locator(`[data-month="${localDay(1).slice(0, 7)}"]`)).toBeVisible();
  await expect(page.getByTestId("audit-rows")).toContainText(`a confirmé la prestation ${ref} réalisée (espace partenaire)`);
  await audit(page, "partner page");
});

test("on a phone, the partner's space reads in Arabic (right to left) and the back-office stays closed to it", async ({ page }, testInfo: TestInfo) => {
  test.skip(testInfo.project.name !== "mobile", "the partner's space on a phone");
  await signInPartner(page);
  await expect(page.getByTestId("partner-portal")).toHaveAttribute("dir", "ltr");
  await expect(page.getByRole("heading", { name: "À réaliser" })).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
  await page.getByRole("link", { name: "ع العربية" }).click();
  await expect(page).toHaveURL(/\/partenaire$/);
  await expect(page.getByTestId("partner-portal")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { name: "للإنجاز" })).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
  await audit(page, "partner space, Arabic");
  await page.goto("/partenaire/releves");
  await expect(page.getByTestId("partner-months")).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
  // The back-office and the owner portal: « Page introuvable » for a partner, nothing of them shown.
  for (const path of ["/admin", "/admin/conciergerie/demandes", "/proprietaire"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Page introuvable" }), path).toBeVisible();
    await expect(page.getByTestId("request-row")).toHaveCount(0);
  }
});
