/**
 * Page speed on a phone over 4G (« Avant la mise en ligne »: main pages in under 2 s), docs/PERFORMANCE.md.
 *
 * Usage, against a production build on the TEST database (never the dev one: it signs the demo accounts in):
 *   DATABASE_URL=<sigma_test> pnpm build && <same env as playwright.config.ts webServer> pnpm start -p 3200
 *   PERF_BASE_URL=http://localhost:3200 BETTER_AUTH_SECRET=<the server's> pnpm exec tsx scripts/perf-measure.ts
 *
 * Each page is opened RUNS times in a fresh context (empty browser cache, as a first visit; the server is warmed by
 * one discarded run) with Pixel 7 emulation, the network throttled to Lighthouse's mobile profile (« Slow 4G »:
 * 150 ms round trip, 1.6 Mbit/s down, 750 kbit/s up) and the CPU slowed 4×. « Usable » is the time from navigation
 * start until the page's main content is visible (a selector per page, below); the median of the runs is printed,
 * with TTFB, FCP, LCP and the bytes transferred (all, and JavaScript).
 */
import { chromium, devices, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { DEMO_PASSWORD, DEMO_TOTP_SECRET } from "../prisma/fixtures";
import { totpCode } from "../tests/support/totp";

const BASE = process.env.PERF_BASE_URL ?? "http://localhost:3200";
const RUNS = Number(process.env.PERF_RUNS ?? 5);
const NETWORK = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 };
const CPU_RATE = 4;

interface Target {
  name: string;
  path: string;
  /** Visible when the page's content (not a loading state) is there. */
  ready: string;
  as?: string;
}

const ONLY = process.env.PERF_ONLY?.split(",");
const ALL_TARGETS: Target[] = [
  { name: "Accueil public", path: "/", ready: "main a[href^='/logements/'] img" },
  { name: "Recherche", path: "/s/hivernage/homes?adults=2", ready: "main a[href^='/logements/'] img" },
  { name: "Fiche logement", path: "/logements/1000", ready: "main h1" },
  { name: "Tableau de bord /admin", path: "/admin", ready: "[data-testid='count-listings']", as: "amine@demo.sigma.test" },
  { name: "Ma journée", path: "/admin/ma-journee", ready: "[data-testid='day']", as: "agent1@demo.sigma.test" },
  { name: "Accueil propriétaire", path: "/proprietaire", ready: "[data-testid='owner-portal'] main h1, [data-testid='owner-portal'] h1", as: "hassan.benjelloun@demo.sigma.test" },
];
const TARGETS = ONLY ? ALL_TARGETS.filter((t) => ONLY.some((o) => t.path === o)) : ALL_TARGETS;

async function signedInState(browser: Browser, email: string) {
  const context = await browser.newContext({ ...devices["Pixel 7"], baseURL: BASE });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  // Staff have double authentification; owners may not.
  const code = page.getByLabel("Code à 6 chiffres");
  await Promise.race([code.waitFor({ timeout: 15_000 }), page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15_000 })]).catch(() => {});
  if (await code.isVisible()) {
    await code.fill(totpCode(DEMO_TOTP_SECRET));
    await page.getByRole("button", { name: "Valider" }).click();
  }
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { waitUntil: "commit" });
  const state = await context.storageState();
  await context.close();
  return state;
}

async function measure(context: BrowserContext, t: Target) {
  const page: Page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", NETWORK);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_RATE });
  await page.addInitScript(() => {
    const w = window as unknown as { __lcp: number };
    w.__lcp = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__lcp = Math.max(w.__lcp, e.startTime);
    }).observe({ type: "largest-contentful-paint", buffered: true });
  });
  await page.goto(t.path, { waitUntil: "commit" });
  await page.locator(t.ready).first().waitFor({ state: "visible", timeout: 60_000 });
  const usable = await page.evaluate(() => performance.now());
  await page.waitForLoadState("load");
  await page.waitForTimeout(500);
  const m = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    const fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0;
    const res = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    const js = res.filter((r) => r.name.endsWith(".js") || r.initiatorType === "script").reduce((s, r) => s + r.transferSize, 0);
    const all = res.reduce((s, r) => s + r.transferSize, nav.transferSize);
    return { ttfb: nav.responseStart, fcp, lcp: (window as unknown as { __lcp: number }).__lcp, all, js, requests: res.length + 1 };
  });
  await page.close();
  return { usable, ...m };
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

async function main() {
  const browser = await chromium.launch();
  const states = new Map<string, Awaited<ReturnType<typeof signedInState>>>();
  console.log(`| Page | Utilisable (médiane) | TTFB | FCP | LCP | Transféré | dont JS | Requêtes |`);
  console.log(`|---|---:|---:|---:|---:|---:|---:|---:|`);
  for (const t of TARGETS) {
    if (t.as && !states.has(t.as)) states.set(t.as, await signedInState(browser, t.as));
    const runs: Awaited<ReturnType<typeof measure>>[] = [];
    for (let i = 0; i <= RUNS; i++) {
      const context = await browser.newContext({ ...devices["Pixel 7"], baseURL: BASE, storageState: t.as ? states.get(t.as) : undefined });
      const r = await measure(context, t);
      await context.close();
      if (i > 0) runs.push(r); // the first run warms the server
    }
    const pick = (k: keyof (typeof runs)[number]) => median(runs.map((r) => r[k]));
    const ms = (v: number) => `${(v / 1000).toFixed(2)} s`;
    const kb = (v: number) => `${Math.round(v / 1024)} Ko`;
    console.log(`| ${t.name} | ${ms(pick("usable"))} | ${ms(pick("ttfb"))} | ${ms(pick("fcp"))} | ${ms(pick("lcp"))} | ${kb(pick("all"))} | ${kb(pick("js"))} | ${pick("requests")} |`);
  }
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
