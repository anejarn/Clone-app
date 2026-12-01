import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import pg from "pg";
import { TEST_DATABASE_URL } from "../../playwright.config";
import { DEMO_GUIDE_TOKENS, DEMO_PASSWORD, DEMO_TOTP_SECRET } from "../../prisma/fixtures";
import { hashGuideToken } from "../../lib/guide/token";
import { totpCode } from "../support/totp";
import { expect, signUp, stayDays, test } from "./fixtures";

/**
 * V2-1, online payment through the SIMULATED provider (the e2e server runs PAYMENTS_PROVIDER=simulated), desktop and
 * phone. The associé turns online payment on for the organization without asking anything by default (other suites'
 * booking requests stay as in V1) and asks a deposit on one home of their own (desktop and phone each have theirs);
 * a guest books it, pays the deposit on the simulated bank's page, the booking is confirmed with its receipt; a
 * declined payment books nothing; the associé cancels the stay and refunds it per its cancellation policy; a guest pays
 * a confirmed conciergerie request from the welcome guide.
 */

const HOME = { desktop: "1067", mobile: "1068" } as const;

async function audit(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), label).toEqual([]);
}

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function signInStaff(page: Page, next: string) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Adresse e-mail").fill("amine@demo.sigma.test");
  await page.getByLabel("Mot de passe").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(totpCode(DEMO_TOTP_SECRET));
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page).toHaveURL(new RegExp(`${next.replace(/[/?]/g, "\\$&")}$`));
}

/** Online payment on for the organization (nothing asked by default), a deposit on `home`. */
async function setUpPayments(page: Page, home: string) {
  await signInStaff(page, "/admin/paiements/parametres");
  const f = page.getByTestId("payment-settings");
  await f.getByLabel("Proposer le paiement en ligne").check();
  await f.getByLabel("Réservations directes : paiement demandé").selectOption("NONE");
  await f.getByLabel("La réservation n'est confirmée qu'une fois le premier paiement accepté").check();
  await f.getByLabel("Paiement en ligne des demandes de conciergerie").check();
  await f.getByLabel("Acompte (% du séjour)").fill("30");
  await f.getByLabel("Solde dû (jours avant l'arrivée)").fill("14");
  await f.getByRole("button", { name: "Enregistrer" }).click();
  await expect(f.getByRole("status")).toHaveText("Paramètres enregistrés.");
  const rule = page.locator(`[data-testid="listing-rule"][data-listing="${home}"]`);
  await rule.getByLabel("Paiement").selectOption("DEPOSIT");
  await rule.getByLabel("Annulation").selectOption("MODERATE");
  await rule.getByRole("button", { name: "Enregistrer" }).click();
  await expect(rule.getByRole("status")).toHaveText("Règle du logement enregistrée.");
  expect(await noSideScroll(page)).toBe(true);
  await audit(page, "/admin/paiements/parametres");
}

/** The first amount in MAD of a text: « 801,30 MAD (30 %) » → 801.3. */
const money = (s: string | null) => Number((/(\d[\d\s\u202f\u00a0]*(?:,\d+)?)\s*MAD/.exec(s ?? "")?.[1] ?? "").replace(/[\s\u202f\u00a0]/g, "").replace(",", "."));

test("a guest pays a deposit on the simulated page, gets the booking and its receipt; a declined payment books nothing; the associé refunds per the policy", async ({ page, browser }, info) => {
  const home = HOME[info.project.name as keyof typeof HOME] ?? HOME.desktop;
  await setUpPayments(page, home);

  const baseURL = info.project.use.baseURL ?? "http://localhost:3100";
  const guestContext = await browser.newContext({ baseURL, locale: "fr-FR", ...(info.project.use.viewport && { viewport: info.project.use.viewport }), ...(info.project.use.isMobile && { isMobile: true, hasTouch: true }) });
  await guestContext.addCookies([{ name: "sigma_consent", value: "ok", url: baseURL }]);
  const guest = await guestContext.newPage();
  await signUp(guest);
  const d = stayDays(info, 200);

  // The tunnel's payment step: the deposit now, the balance before its due day, the policy.
  await guest.goto(`/logements/${home}/reserver?checkin=${d(0)}&checkout=${d(3)}&adults=2`);
  const step = guest.getByTestId("payment-step");
  await expect(step.getByTestId("payment-now")).toContainText("Acompte à payer maintenant");
  await expect(step.getByTestId("payment-balance")).toContainText("Solde de");
  await expect(guest.getByTestId("payment-policy")).toContainText("100 % remboursé jusqu'à 5 jour(s) avant l'arrivée");
  const title = (await guest.getByTestId("booking-request").locator("aside p.font-semibold").textContent())!;
  const total = money(await guest.getByTestId("request-total").textContent());
  const deposit = money(await step.getByTestId("payment-now").textContent());
  expect(deposit).toBeGreaterThan(0);
  expect(deposit).toBeLessThan(total);
  expect(await noSideScroll(guest)).toBe(true);
  await audit(guest, "reserver with payment");

  // A declined payment: no booking.
  await guest.getByRole("button", { name: /^Payer l'acompte/ }).click();
  await expect(guest).toHaveURL(/\/paiement\/simulation\?/);
  await expect(guest.getByTestId("simulated-amount")).toBeVisible();
  await guest.getByRole("button", { name: "Refuser le paiement · Decline" }).click();
  await expect(guest).toHaveURL(/\/paiement\/retour\//);
  await expect(guest.getByTestId("payment-return")).toHaveAttribute("data-status", "FAILED");
  await expect(guest.getByTestId("payment-return-title")).toHaveText("Paiement refusé");
  await guest.goto("/trips");
  await expect(guest.getByTestId("trip")).toHaveCount(0);

  // Paid: the booking is confirmed, with its receipt.
  await guest.goto(`/logements/${home}/reserver?checkin=${d(0)}&checkout=${d(3)}&adults=2`);
  await guest.getByRole("button", { name: /^Payer l'acompte/ }).click();
  await expect(guest).toHaveURL(/\/paiement\/simulation\?/);
  await audit(guest, "simulated bank");
  await guest.getByRole("button", { name: "Payer (succès) · Pay (success)" }).click();
  await expect(guest.getByTestId("payment-return")).toHaveAttribute("data-status", "SUCCEEDED");
  await expect(guest.getByTestId("payment-return-title")).toHaveText("Paiement accepté");
  await expect(guest.getByTestId("payment-return-body")).toHaveText("Votre réservation est confirmée. Votre reçu vous est envoyé par e-mail.");
  const receiptHref = (await guest.getByTestId("payment-receipt-link").getAttribute("href"))!;
  const pdf = await guest.request.get(receiptHref);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  await audit(guest, "payment return");
  await guest.getByRole("link", { name: "Voir mes séjours" }).click();
  const trip = guest.getByTestId("trip");
  await expect(trip).toHaveCount(1);
  const pay = trip.getByTestId("trip-payment");
  await expect(pay).toHaveAttribute("data-state", "BALANCE_DUE");
  await expect(pay).toContainText("Payé :");
  await expect(pay.getByTestId("trip-due")).toContainText("Reste à payer");
  await expect(pay.getByTestId("trip-pay")).toHaveText(/^Payer le solde/);
  await expect(pay.getByTestId("trip-receipt")).toHaveText(/^Reçu RC-\d{6}$/);
  expect(await noSideScroll(guest)).toBe(true);
  await guestContext.close();

  // The associé sees it, cancels the stay and refunds it per its policy (100 % more than 5 days before arrival).
  await page.goto("/admin/paiements?status=SUCCEEDED&purpose=BOOKING");
  const row = page.getByTestId("payment-row").filter({ hasText: title.trim() }).first();
  await expect(row).toContainText("Payé");
  await row.getByRole("link").click();
  await expect(page.getByTestId("payment-detail")).toHaveAttribute("data-status", "SUCCEEDED");
  await audit(page, "payment detail");
  const paymentUrl = page.url();
  await page.getByRole("link", { name: "Voir la réservation" }).click();
  await page.getByLabel("Je confirme l'annulation").check();
  await page.getByRole("button", { name: "Annuler la réservation" }).click();
  await expect(page.getByText(/annulée/i).first()).toBeVisible();
  await page.goto(paymentUrl);
  await expect(page.getByTestId("refund-suggestion")).toContainText("Politique modérée");
  await expect(page.getByTestId("refund-suggestion")).toContainText("100 % du séjour remboursable");
  const form = page.getByTestId("refund-form");
  expect(Number((await form.getByLabel("Montant à rembourser (MAD)").inputValue()).replace(",", "."))).toBe(deposit);
  await form.getByLabel("Raison (envoyée au journal, pas au voyageur)").fill("Annulation selon la politique modérée");
  page.once("dialog", (dlg) => dlg.accept());
  await form.getByRole("button", { name: "Rembourser" }).click();
  // Everything refunded: the form gives way to the refund's line.
  await expect(page.getByTestId("refund-row").first()).toHaveAttribute("data-status", "SUCCEEDED");
  await expect(page.getByTestId("refundable")).toHaveText("Remboursable : 0 MAD");
  await expect(page.getByTestId("payment-journal")).toContainText("Remboursement en ligne");

  // The reconciliation lists it, matched with the journal.
  await page.goto("/admin/paiements/rapprochement");
  await expect(page.getByTestId("recon-payments")).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
  await audit(page, "reconciliation");
});

test("a guest pays a confirmed conciergerie request from the welcome guide", async ({ page }, info) => {
  // A request of the upcoming demo stay, confirmed by the team with its final price (each project its own hour).
  const minutes = info.project.name === "mobile" ? 11 * 60 : 9 * 60;
  const client = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
  await client.query(
    `INSERT INTO service_requests ("id", "organizationId", "bookingId", "serviceId", "partnerId", "status", "serviceDate", "startMinutes", "scheduledAt", "quantity", "persons",
       "titleSnapshot", "category", "pricingModel", "unitSaleCents", "unitPartnerCents", "saleTotalCents", "partnerTotalCents", "marginCents", "contactPhone", "guestLocale",
       "sentAt", "sentVia", "confirmedAt", "updatedAt")
     SELECT $1, b."organizationId", b."id", s."id", s."partnerId", 'CONFIRMED', b."checkIn", $2, b."checkIn" + make_interval(mins => $2), 1, 1,
       'Dîner sous les étoiles à Agafay', 'ACTIVITY', 'PER_PERSON', 50000, 38000, 50000, 38000, 12000, '+44 7700 900000', 'en', now() - interval '1 hour', 'PHONE', now(), now()
     FROM guide_links g JOIN bookings b ON b."id" = g."bookingId" JOIN services s ON s."id" = 'svc_demo_agafay'
     WHERE g."tokenHash" = $3`,
    [`e2e-pay-${info.project.name}-${Date.now()}`, minutes, hashGuideToken(DEMO_GUIDE_TOKENS.upcoming)],
  );
  await client.end();
  // Online payment for services is on (the first test turns it on; this one does too, in case it runs first).
  await signInStaff(page, "/admin/paiements/parametres");
  const f = page.getByTestId("payment-settings");
  await f.getByLabel("Proposer le paiement en ligne").check();
  await f.getByLabel("Réservations directes : paiement demandé").selectOption("NONE");
  await f.getByLabel("Paiement en ligne des demandes de conciergerie").check();
  await f.getByRole("button", { name: "Enregistrer" }).click();
  await expect(f.getByRole("status")).toHaveText("Paramètres enregistrés.");

  const time = `${String(minutes / 60).padStart(2, "0")}:00`;
  await page.goto(`/guide/${DEMO_GUIDE_TOKENS.upcoming}`);
  const row = page.getByTestId("guest-request").filter({ hasText: time }).filter({ hasText: /Agafay/ }).first();
  await row.getByTestId("guest-request-pay").click();
  await expect(page).toHaveURL(/\/paiement\/simulation\?/);
  await expect(page.getByTestId("simulated-amount")).toHaveText("500,00 MAD");
  await page.getByRole("button", { name: "Payer (succès) · Pay (success)" }).click();
  await expect(page.getByTestId("payment-return")).toHaveAttribute("data-status", "SUCCEEDED");
  // The stay's language is English.
  await expect(page.getByTestId("payment-return-title")).toHaveText("Payment accepted");
  await page.goto(`/guide/${DEMO_GUIDE_TOKENS.upcoming}`);
  const paid = page.getByTestId("guest-request").filter({ hasText: time }).filter({ hasText: /Agafay/ }).first();
  await expect(paid).toContainText("Paid online");
  await expect(paid.getByTestId("guest-request-pay")).toHaveCount(0);
});
