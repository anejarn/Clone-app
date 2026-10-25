import { expect, signUp, test } from "./fixtures";

/** The home's public page (V2-3, brought forward): from a card to the direct booking request, on desktop and phone. */

test("a card opens the home's page, chosen dates are priced, and the request is sent", async ({ page }, testInfo) => {
  await signUp(page);
  await page.goto("/");
  const region = page.getByRole("region", { name: "Logements populaires · Hivernage" });
  // Each project (and each retry or repetition) books its own home and month, so parallel runs never collide.
  const shift = testInfo.repeatEachIndex * 2 + testInfo.retry;
  const card = region.getByTestId("card-container").nth(testInfo.project.name === "mobile" ? 4 : 3);
  const title = (await card.getByTestId("listing-card-title").textContent())!;
  await card.click();
  await expect(page).toHaveURL(/\/logements\/\d+(\?|$)/);
  await expect(page.getByTestId("listing-title")).toBeVisible();
  await expect(page.getByTestId("listing-page")).toContainText(title.split(" · ")[1]);
  await expect(page.getByTestId("neighbourhood-map")).toBeVisible();
  // Never the street address (seeded as « <n> <street>, <neighbourhood>, Marrakech »).
  await expect(page.getByTestId("listing-page")).not.toContainText(/\d+ [^,·\n]+, [^,·\n]+, Marrakech/);

  const book = page.getByTestId("booking-card");
  // The homepage's cards carry their weekend: the page opens on it, priced. Start over with other dates.
  if (await book.getByRole("button", { name: "Effacer les dates" }).isVisible()) await book.getByRole("button", { name: "Effacer les dates" }).click();
  await expect(book.getByRole("button", { name: "Demander à réserver" })).toBeDisabled();
  for (let i = 0; i < 6 + shift; i += 1) await page.getByRole("button", { name: "Mois suivant" }).click();
  const calendar = page.locator("#disponibilites");
  await calendar.locator('button[aria-label*="possible en arrivée"]:visible').first().click();
  await expect(page.getByTestId("calendar-hint")).toContainText("choisissez le départ");
  await calendar.locator('button[aria-label*="possible en départ"]:visible').first().click();

  const breakdown = book.getByTestId("price-breakdown");
  await expect(breakdown).toBeVisible();
  await expect(breakdown.getByTestId("stay-total")).toHaveText(/^\d[\d\s]*MAD$/);
  const total = (await breakdown.getByTestId("stay-total").textContent())!;
  await expect(book.getByTestId("chosen-checkout")).toHaveText(/^\d{2}\/\d{2}\/\d{4}$/);

  await book.getByRole("link", { name: "Demander à réserver" }).click();
  await expect(page).toHaveURL(/\/logements\/\d+\/reserver\?checkin=/);
  // The server prices the stay again: the same total.
  await expect(page.getByTestId("request-total")).toHaveText(total);
  await page.getByRole("button", { name: "Envoyer la demande" }).click();
  await expect(page).toHaveURL(/\/trips$/);
  await expect(page.getByRole("heading", { name: "Séjours à venir" })).toBeVisible();
});

test("the request page asks a visitor to sign in first, and other homes are a 404", async ({ page }) => {
  await page.goto("/logements/1000/reserver?checkin=2027-09-01&checkout=2027-09-04&adults=2");
  await expect(page).toHaveURL(/\/login\?next=%2Flogements%2F1000%2Freserver/);
  for (const path of ["/logements/introuvable", "/logements/%00", "/logements/introuvable/reserver"]) {
    const r = await page.goto(path);
    expect(r?.status(), path).toBe(404);
    await expect(page.getByRole("heading", { name: "Page introuvable" })).toBeVisible();
  }
});
