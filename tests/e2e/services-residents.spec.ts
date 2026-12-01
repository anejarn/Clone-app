import AxeBuilder from "@axe-core/playwright";
import type { Browser, Page, TestInfo } from "@playwright/test";
import { DEMO_COPRO, DEMO_PASSWORD, DEMO_TOTP_SECRET } from "../../prisma/fixtures";
import { totpCode } from "../support/totp";
import { expect, test } from "./fixtures";

/**
 * V2-6, services aux résidents, in the browser, on the seeded demo copropriété. Desktop: the demo copropriétaire asks
 * for a maintenance job → an associé sends a devis → the resident accepts it online → the associé schedules it with
 * the field agent → the agent does the task (check-list, photos) on Mes tâches → the resident sees the job done, its
 * report and the PDF. Phone: the residents' services in Arabic (right to left), no sideways scroll, accessible, the
 * seeded visit report.
 */

const COPRO = DEMO_COPRO.id;
const NADIA = DEMO_COPRO.owners[0][2]!;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const marrakechDay = (offset: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Casablanca", year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.now() + offset * 86_400_000);

async function signInCoowner(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill(NADIA);
  await page.getByLabel("Mot de passe").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(new RegExp(`/copropriete/${COPRO}$`));
}

async function signInStaff(page: Page, email: string, next: string) {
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
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), label).toEqual([]);
}

test("on a desktop: maintenance requested → devis → accepted → done by the agent → the resident sees the report", async ({ page, context }, testInfo: TestInfo) => {
  test.skip(testInfo.project.name !== "desktop", "checked on a desktop");
  test.setTimeout(180_000);
  const browser = context.browser() as Browser;
  const subject = `Prise de la cuisine grillée ${Date.now()}`;

  // 1. The resident asks.
  const rc = await browser.newContext({ locale: "fr-FR", viewport: { width: 1280, height: 900 } });
  const resident = await rc.newPage();
  resident.on("dialog", (d) => d.accept());
  await signInCoowner(resident);
  await resident.getByRole("link", { name: "Services", exact: true }).click();
  await expect(resident.getByRole("heading", { level: 1 })).toHaveText("Services à domicile");
  await resident.getByText("Demander une intervention").click();
  const ask = resident.getByTestId("resident-maintenance-form");
  await ask.getByLabel("Type d'intervention").selectOption({ label: "Électricité (démo)" });
  await ask.getByLabel("Objet").fill(subject);
  await ask.getByLabel("Description du problème").fill("La prise derrière le frigo a noirci et ne marche plus.");
  await ask.getByLabel(/Photos/).setInputFiles({ name: "prise.png", mimeType: "image/png", buffer: PNG });
  await ask.getByRole("button", { name: "Envoyer" }).click();
  await expect(ask.getByRole("status")).toContainText("Demande envoyée");
  const row = resident.getByTestId("resident-my-request").filter({ hasText: subject });
  await expect(row).toHaveAttribute("data-status", "NEW");

  // 2. The associé sends the devis.
  page.on("dialog", (d) => d.accept());
  await signInStaff(page, "amine@demo.sigma.test", "/admin/services-residents");
  await page.getByTestId("resident-request-row").filter({ hasText: subject }).getByRole("link").click();
  await expect(page.getByTestId("resident-status")).toHaveText("Nouvelle");
  const quote = page.getByTestId("resident-quote-form");
  await quote.getByLabel("Désignation 1", { exact: true }).fill("Remplacement de la prise (fournie)");
  await quote.getByLabel("Qté 1", { exact: true }).fill("1");
  await quote.getByLabel("Prix unitaire (MAD) 1", { exact: true }).fill("350");
  await quote.getByLabel("Coût unitaire (MAD) 1", { exact: true }).fill("220");
  await quote.getByRole("button", { name: "Envoyer le devis" }).click();
  await expect(page.getByTestId("resident-status")).toHaveText("Devis envoyé");
  await expect(page.getByTestId("resident-margin")).toContainText("130");
  const requestUrl = page.url();

  // 3. The resident accepts it online (the cost is never shown).
  await row.getByRole("link").click();
  await expect(resident.getByTestId("resident-quote-total")).toContainText("350,00");
  await expect(resident.getByTestId("resident-quote-view")).not.toContainText("220");
  await resident.getByTestId("resident-accept-quote").getByRole("button", { name: "Accepter le devis" }).click();
  await expect(resident.getByTestId("resident-request-status")).toHaveText("Devis accepté");

  // 4. The associé schedules it with the field agent.
  await page.goto(requestUrl);
  await expect(page.getByTestId("resident-status")).toHaveText("Devis accepté");
  const schedule = page.getByTestId("resident-schedule-form");
  await schedule.getByLabel("Jour").fill(marrakechDay(1));
  await schedule.getByLabel("Début").fill("10:00");
  await schedule.getByLabel("Fin").fill("12:00");
  await schedule.getByLabel("Membre de l'équipe").selectOption({ label: "Youssef" });
  await schedule.getByRole("button", { name: "Planifier" }).click();
  await expect(schedule.getByRole("status")).toContainText("Intervention planifiée.");
  await expect(page.getByTestId("resident-status")).toHaveText("Planifiée");
  const taskHref = await page.getByRole("link", { name: "Voir la tâche" }).getAttribute("href");
  expect(taskHref).toMatch(/^\/admin\/mes-taches\//);

  // 5. The agent does it: check-list, photos, done.
  const ac = await browser.newContext({ locale: "fr-FR", viewport: { width: 1280, height: 900 } });
  const agent = await ac.newPage();
  await signInStaff(agent, "agent1@demo.sigma.test", taskHref!);
  await expect(agent.getByTestId("task-resident")).toContainText("Nadia El Amrani");
  await agent.getByRole("button", { name: "Commencer la tâche" }).click();
  const items = agent.getByTestId("checklist-item");
  await expect(items.first()).toBeVisible();
  const count = await items.count();
  for (let i = 0; i < count; i += 1) await items.nth(i).getByRole("checkbox").check();
  await expect(agent.locator("[data-testid=checklist-item][data-checked=true]")).toHaveCount(count);
  const photos = agent.locator('input[type=file][capture="environment"]');
  const n = await photos.count();
  for (let i = 0; i < n; i += 1) {
    await photos.nth(i).setInputFiles({ name: `photo-${i}.png`, mimeType: "image/png", buffer: PNG });
    await expect(agent.getByText(/^Photo ajoutée \(1\)$/)).toHaveCount(i + 1);
  }
  await agent.getByRole("button", { name: "Terminer la tâche" }).click();
  await expect(agent.getByRole("status")).toContainText("Tâche terminée");
  await ac.close();

  // 6. The resident sees the job done, the check-list, the photos and the report.
  await resident.reload();
  await expect(resident.getByTestId("resident-request-status")).toHaveText("Réalisée");
  await expect(resident.getByTestId("resident-report")).toContainText("Points contrôlés");
  await expect(resident.getByTestId("resident-work-photos").getByRole("img").first()).toBeVisible();
  const href = await resident.getByTestId("resident-report-link").getAttribute("href");
  const pdf = await resident.request.get(href!);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  await audit(resident, "resident request (done)");
  await rc.close();

  // The associé sees it done and posted to the organization's journal.
  await page.reload();
  await expect(page.getByTestId("resident-status")).toHaveText("Réalisée");
  await expect(page.getByTestId("resident-journal").locator("[data-account=SERVICE_MARGIN]")).toContainText("130");
});

test("on a phone, the residents' services in Arabic: right to left, no sideways scroll, accessible, the visit report", async ({ page }, testInfo: TestInfo) => {
  test.skip(testInfo.project.name !== "mobile", "checked on a phone");
  test.setTimeout(90_000);
  await signInCoowner(page);
  await page.getByRole("link", { name: "ع العربية" }).click();
  await page.goto(`/copropriete/${COPRO}/services`);
  const portal = page.getByTestId("coowner-portal");
  await expect(portal).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("الخدمات المنزلية");
  await expect(page.getByTestId("resident-my-requests")).toContainText("عرض أسعار للموافقة");
  await expect(page.getByTestId("resident-my-plan")).toContainText("زيارتان في الشهر");
  expect(await noSideScroll(page)).toBe(true);
  await audit(page, "services (ar)");
  // The visit report of the seeded plan.
  await page.getByTestId("resident-plan-reports").getByRole("link").first().click();
  await expect(page.getByTestId("resident-request-status")).toHaveText("تم الإنجاز");
  await expect(page.getByTestId("resident-work-note")).toContainText("Plantes arrosées");
  expect(await noSideScroll(page)).toBe(true);
  // A devis waiting for the answer, in Arabic.
  await page.goto(`/copropriete/${COPRO}/services/rr_demo_quoted`);
  await expect(page.getByTestId("resident-quote-view")).toContainText("في انتظار جوابكم");
  expect(await noSideScroll(page)).toBe(true);
  await audit(page, "devis (ar)");
  // Not another resident's request.
  await page.goto(`/copropriete/${COPRO}/services/does-not-exist`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("الطلب غير موجود");
});
