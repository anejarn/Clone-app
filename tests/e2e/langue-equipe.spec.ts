import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { DEMO_PASSWORD, DEMO_TOTP_SECRET } from "../../prisma/fixtures";
import { totpCode } from "../support/totp";
import { expect, test } from "./fixtures";

/**
 * The team back-office in French, Arabic (right to left) and English: a member switches the language from the frame,
 * it is kept on their account (still there on the next page, tab titles included), visits other translated sections
 * (Opérations, Pannes, Inspections, Réservations, Calendrier, Biens, Déclarations: right to left, audited), and switches
 * back. Desktop: an associé on the dashboard
 * (Othman, used by no other suite); phone: an agent on Ma journée (Khadija, likewise). Each test ends in French.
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

/** The page's own <main> (a page left by a client-side navigation can stay in the document, hidden). */
const main = (page: Page) => page.locator("main[dir]").filter({ visible: true });

/** The visible switch (the phone's top bar or the sidebar's footer). */
const switchTo = (page: Page, name: RegExp) => page.getByTestId("staff-language").filter({ visible: true }).getByRole("button", { name }).click();

test("an associé reads the dashboard in Arabic, right to left, then in English, and goes back to French", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one account, one project (the language is the account's)");
  // Sixteen sections, each audited with axe: longer than the default 30 s.
  test.setTimeout(150_000);
  await signIn(page, "othman@demo.sigma.test", "/admin");
  await expect(page.getByRole("heading", { level: 1, name: "Tableau de bord" })).toBeVisible();

  await switchTo(page, /العربية/);
  await expect(page.getByRole("heading", { level: 1, name: "لوحة القيادة" })).toBeVisible();
  await expect(main(page)).toHaveAttribute("dir", "rtl");
  await expect(main(page)).toHaveAttribute("lang", "ar");
  await expect(page.getByRole("navigation", { name: "فضاء الفريق" }).getByRole("link", { name: "الحجوزات" })).toBeVisible();
  await expect(page.getByTestId("dashboard-indicators").getByRole("heading", { name: "المؤشرات" })).toBeVisible();
  // The sidebar is on the right in Arabic.
  const aside = await page.locator("aside").boundingBox();
  expect(aside!.x).toBeGreaterThan(600);
  // Amounts and dates keep Latin digits, JJ/MM/AAAA.
  await expect(page.locator("main > p").first()).toContainText(/\d{2}\/\d{2}\/\d{4}/);
  await audit(page, "dashboard in Arabic");

  // Kept on the account: the next page is in Arabic too.
  await page.goto("/admin/mes-taches");
  await expect(page.getByRole("heading", { level: 1, name: "مهامي" })).toBeVisible();
  await expect(page).toHaveTitle("مهامي · فضاء فريق سيغما");

  // Other translated sections, right to left, with their tab titles, audited too.
  const sections = [
    { path: "/admin/operations", heading: "العمليات", control: page.getByRole("button", { name: "تصفية" }) },
    { path: "/admin/pannes", heading: "الأعطال", control: page.getByRole("link", { name: "الإبلاغ عن عطل" }) },
    { path: "/admin/inspections", heading: "المعاينات", control: page.getByRole("button", { name: "بدء المعاينة" }) },
    { path: "/admin/reservations", heading: "الحجوزات", control: page.getByRole("link", { name: "إدخال جديد" }) },
    { path: "/admin/calendrier", heading: "التقويم", control: page.getByRole("navigation", { name: "الفترة" }) },
    { path: "/admin/biens", heading: "العقارات", control: page.getByRole("link", { name: "عقار جديد" }) },
    { path: "/admin/declarations", heading: "التصاريح", control: page.getByTestId("export-csv") },
    { path: "/admin/messagerie", heading: "الرسائل", control: page.getByTestId("conversation-count") },
    { path: "/admin/synchronisation", heading: "المزامنة", control: page.getByTestId("sync-conflicts-count") },
    { path: "/admin/prix", heading: "الأسعار", control: page.getByTestId("rule-count") },
    { path: "/admin/conciergerie", heading: "الكونسيرج", control: page.getByTestId("service-count") },
    { path: "/admin/avis", heading: "التقييمات", control: page.getByRole("button", { name: "تصفية" }) },
    { path: "/admin/utilisateurs", heading: "المستخدمون", control: page.getByTestId("user-count") },
    { path: "/admin/parametres", heading: "الإعدادات", control: page.getByTestId("tax-warning") },
  ];
  for (const s of sections) {
    await page.goto(s.path);
    await expect(page.getByRole("heading", { level: 1, name: s.heading })).toBeVisible();
    await expect(main(page)).toHaveAttribute("dir", "rtl");
    await expect(main(page)).toHaveAttribute("lang", "ar");
    await expect(s.control.filter({ visible: true }).first()).toBeVisible();
    await expect(page).toHaveTitle(`${s.heading} · فضاء فريق سيغما`);
    await audit(page, `${s.path} in Arabic`);
  }
  await page.goto("/admin/mes-taches");

  await switchTo(page, /English/);
  await expect(page.getByRole("heading", { level: 1, name: "My tasks" })).toBeVisible();
  await expect(main(page)).toHaveAttribute("dir", "ltr");
  await expect(page).toHaveTitle("My tasks · Sigma team space");
  await page.goto("/admin");
  await expect(page.getByTestId("kpi-revenue")).toContainText(/MAD [\d,]+/);

  await switchTo(page, /Français/);
  await expect(page.getByRole("heading", { level: 1, name: "Tableau de bord" })).toBeVisible();
  await expect(page).toHaveTitle("Tableau de bord · Espace équipe Sigma");
  // Every back-office section follows the member's language: Finances in French again, left to right.
  await page.goto("/admin/finances");
  await expect(main(page)).toHaveAttribute("lang", "fr");
  await expect(main(page)).toHaveAttribute("dir", "ltr");
});

test("an agent uses Ma journée in Arabic on a phone, then goes back to French", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "one account, one project (the language is the account's)");
  await signIn(page, "agent2@demo.sigma.test", "/admin/ma-journee");
  await switchTo(page, /العربية/);
  await expect(page.getByRole("heading", { level: 1, name: "يومي" })).toBeVisible();
  await expect(main(page)).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("network-status")).toHaveText("متصل");
  await expect(page.getByTestId("day").first().getByRole("heading")).toContainText(/اليوم ·/);
  await audit(page, "Ma journée in Arabic");
  // Reporting a breakdown from the phone, in Arabic too.
  await page.goto("/admin/pannes/nouvelle");
  await expect(page.getByRole("heading", { level: 1, name: "الإبلاغ عن عطل" })).toBeVisible();
  await expect(main(page)).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("button", { name: "الإبلاغ عن العطل" })).toBeVisible();
  await audit(page, "new breakdown in Arabic");
  await page.goto("/admin/ma-journee");
  await switchTo(page, /Français/);
  await expect(page.getByRole("heading", { level: 1, name: "Ma journée" })).toBeVisible();
  await expect(page.getByTestId("network-status")).toHaveText("En ligne");
});
