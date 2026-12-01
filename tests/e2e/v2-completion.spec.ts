import type { Browser, Page, TestInfo } from "@playwright/test";
import { DEMO_COPRO, DEMO_PASSWORD, DEMO_TOTP_SECRET } from "../../prisma/fixtures";
import { totpCode } from "../support/totp";
import { expect, test } from "./fixtures";

/**
 * V2 completion, in the browser, on the seeded demo data (desktop):
 * - a proxy vote: a copropriétaire gives the proxy of their lot to another one for the seeded extraordinary assembly;
 *   the holder votes for that lot; the giver sees the vote cast by their holder and can no longer vote; the associé
 *   sees the proxy and the participation by proxy;
 * - an owner asks for a service at one of the homes managed for them (owner portal); an associé finds it among the
 *   residents' requests as an owner's and chooses to deduct it from the owner's next statement; the owner sees it.
 */

const COPRO = DEMO_COPRO.id;
const NADIA = DEMO_COPRO.owners[0][2]!;
const KARIM = DEMO_COPRO.owners[1][2]!;
const KARIM_NAME = DEMO_COPRO.owners[1][1];
const NADIA_NAME = DEMO_COPRO.owners[0][1];
const YEAR = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Casablanca", year: "numeric" }).format(Date.now());
const AG = new RegExp(`Assemblée générale extraordinaire ${YEAR} \\(pouvoirs\\)`);

async function signIn(page: Page, email: string, opts: { next?: string; totp?: boolean } = {}) {
  await page.goto(opts.next ? `/login?next=${encodeURIComponent(opts.next)}` : "/login");
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  if (opts.totp) {
    await page.getByLabel("Code à 6 chiffres").fill(totpCode(DEMO_TOTP_SECRET));
    await page.getByRole("button", { name: "Valider" }).click();
  }
}

async function openAssembly(browser: Browser, email: string) {
  const c = await browser.newContext({ locale: "fr-FR", viewport: { width: 1280, height: 900 } });
  const p = await c.newPage();
  p.on("dialog", (d) => d.accept());
  await signIn(p, email);
  await expect(p).toHaveURL(new RegExp(`/copropriete/${COPRO}$`));
  await p.goto(`/copropriete/${COPRO}/assemblees`);
  await p.getByRole("link", { name: AG }).click();
  await expect(p.getByTestId("coowner-vote-state")).toHaveText("Le vote est ouvert.");
  return { c, p };
}

test("on a desktop, a copropriétaire gives a proxy and the holder votes for the lot", async ({ page, context }, testInfo: TestInfo) => {
  test.skip(testInfo.project.name !== "desktop", "checked on a desktop");
  test.setTimeout(180_000);
  const browser = context.browser() as Browser;

  // 1. Nadia gives the proxy of lot A01 to Karim (the limit per holder is shown, « à faire valider »).
  const nadia = await openAssembly(browser, NADIA);
  const proxies = nadia.p.getByTestId("coowner-proxies");
  await expect(proxies).toContainText("à faire valider par un juriste");
  const give = proxies.getByTestId("coowner-give-proxy").first();
  await give.getByRole("combobox").selectOption({ label: KARIM_NAME });
  await give.getByRole("button", { name: "Donner le pouvoir" }).click();
  await expect(proxies.getByTestId("coowner-proxy-lot").first()).toContainText(`pouvoir donné à ${KARIM_NAME}`);
  // She no longer votes for that lot herself: no form for A01, only for her other lot (P01).
  const resolution = nadia.p.locator('[data-testid="coowner-resolution"][data-position="1"]');
  await expect(resolution.getByTestId("coowner-proxy-given")).toContainText("Lot A01");
  await expect(resolution.getByTestId("coowner-vote-form")).toHaveCount(1);
  await expect(resolution.getByTestId("coowner-vote-form")).toContainText("Lot P01");
  // The proxy can still be revoked (the lot has not voted).
  await expect(proxies.getByTestId("coowner-revoke-proxy")).toBeVisible();

  // 2. Karim votes for his own lot and, as the holder, for Nadia's.
  const karim = await openAssembly(browser, KARIM);
  const kRes = karim.p.locator('[data-testid="coowner-resolution"][data-position="1"]');
  const held = kRes.getByTestId("coowner-proxy-vote-form");
  await expect(held).toContainText(`Lot A01 (90 tantièmes) — pouvoir de ${NADIA_NAME}`);
  await held.getByLabel("Pour").check();
  await held.getByRole("button", { name: "Voter" }).click();
  await expect(kRes.getByTestId("coowner-my-vote").filter({ hasText: "Lot A01" })).toContainText("Votre vote : Pour");
  // No second vote for the lot.
  await expect(kRes.getByTestId("coowner-proxy-vote-form")).toHaveCount(0);
  await karim.c.close();

  // 3. Nadia sees the vote cast by her holder; the proxy can no longer be revoked.
  await nadia.p.reload();
  await expect(nadia.p.locator('[data-testid="coowner-resolution"][data-position="1"]').getByTestId("coowner-my-vote").filter({ hasText: "Lot A01" })).toContainText("Vote exprimé par votre mandataire : Pour");
  await expect(nadia.p.getByTestId("coowner-revoke-proxy")).toHaveCount(0);
  await expect(nadia.p.getByTestId("coowner-proxies")).toContainText("Le mandataire a déjà voté");
  await nadia.c.close();

  // 4. The associé sees the proxy and the participation by proxy.
  page.on("dialog", (d) => d.accept());
  await signIn(page, "amine@demo.sigma.test", { next: `/admin/syndic/${COPRO}/assemblees`, totp: true });
  await page.getByRole("link", { name: AG }).click();
  const list = page.getByTestId("syndic-proxies");
  await expect(list.getByTestId("syndic-proxy")).toContainText(`Lot A01 : ${NADIA_NAME} donne pouvoir à ${KARIM_NAME}`);
  await expect(list.getByTestId("syndic-proxy")).toContainText("1 vote(s) exprimé(s)");
  await expect(list).toContainText("à faire valider par un juriste");
  await expect(page.locator('[data-testid="syndic-resolution"][data-position="1"]').getByTestId("syndic-live")).toContainText("dont 1 lot(s) par pouvoir");
  // A proxy whose holder has voted is not offered for revocation.
  await expect(list.getByTestId("syndic-revoke-proxy")).toHaveCount(0);
});

test("on a desktop, an owner asks for a service at a managed home; the associé deducts it from the next statement", async ({ page, context }, testInfo: TestInfo) => {
  test.skip(testInfo.project.name !== "desktop", "checked on a desktop");
  test.setTimeout(180_000);
  const browser = context.browser() as Browser;
  const subject = `Robinet qui fuit ${Date.now()}`;

  // 1. The owner (Nadia El Fassi) asks from her portal.
  const oc = await browser.newContext({ locale: "fr-FR", viewport: { width: 1280, height: 900 } });
  const owner = await oc.newPage();
  owner.on("dialog", (d) => d.accept());
  await signIn(owner, "nadia.elfassi@demo.sigma.test");
  await expect(owner).toHaveURL(/\/proprietaire$/);
  await owner.getByRole("link", { name: "Services", exact: true }).click();
  await expect(owner.getByRole("heading", { level: 1 })).toHaveText("Services pour vos logements");
  // The maintenance form is open when the owner has no request yet; opened by its title otherwise (a second run).
  const ask = owner.getByTestId("owner-maintenance-form");
  await expect(owner.getByText("Demander une intervention")).toBeVisible();
  if (!(await ask.getByLabel("Logement").isVisible())) await owner.getByText("Demander une intervention").click();
  await expect(ask.getByLabel("Logement")).toBeVisible();
  await ask.getByLabel("Type d'intervention").selectOption({ label: "Plomberie (démo)" });
  await ask.getByLabel("Objet").fill(subject);
  await ask.getByLabel("Description du problème").fill("Le robinet de la cuisine goutte en permanence.");
  await ask.getByRole("button", { name: "Envoyer" }).click();
  const mine = owner.getByTestId("owner-my-request").filter({ hasText: subject });
  await expect(mine).toHaveAttribute("data-status", "NEW");
  await mine.getByRole("link").click();
  await expect(owner.getByTestId("owner-service-request-status")).toHaveText("Reçue");
  const requestUrl = owner.url();

  // 2. The associé finds it among the owners' requests and chooses the deduction from the statement.
  page.on("dialog", (d) => d.accept());
  await signIn(page, "amine@demo.sigma.test", { next: "/admin/services-residents?demandeur=proprietaires&statut=tous", totp: true });
  const row = page.getByTestId("resident-request-row").filter({ hasText: subject });
  await expect(row).toContainText("Propriétaire");
  await expect(row).toContainText("Nadia El Fassi");
  await row.getByRole("link").click();
  const billing = page.getByTestId("resident-billing");
  await expect(billing).toContainText("Règlement — propriétaire d'un logement géré");
  await billing.getByLabel("Mode de règlement").selectOption("OWNER_STATEMENT");
  await billing.getByRole("button", { name: "Enregistrer le mode de règlement" }).click();
  await expect(billing.getByRole("status")).toContainText("Mode de règlement enregistré.");
  await expect(billing.getByTestId("resident-statement-state")).toHaveAttribute("data-state", "TO_COME");

  // 3. The owner sees how it will be settled; another owner gets nothing of it.
  await owner.goto(requestUrl);
  await expect(owner.getByTestId("owner-service-statement")).toContainText("déduit de votre prochain relevé");
  await oc.close();
  const other = await browser.newContext({ locale: "fr-FR", viewport: { width: 1280, height: 900 } });
  const op = await other.newPage();
  await signIn(op, "hassan.benjelloun@demo.sigma.test");
  await expect(op).toHaveURL(/\/proprietaire$/);
  await op.goto(requestUrl);
  await expect(op.getByRole("heading", { level: 1 })).toHaveText("Demande introuvable");
  await op.goto("/proprietaire/services");
  await expect(op.getByTestId("owner-my-request").filter({ hasText: subject })).toHaveCount(0);
  await other.close();
});
