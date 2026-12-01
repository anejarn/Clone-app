"use server";

import { refresh, updateTag } from "next/cache";
import { REVENUE_PATH } from "@/lib/admin/sections";
import { TAGS } from "@/lib/data/repo";
import { fill, plural, staffMessages } from "@/lib/i18n/staff";
import { MAX_CSV_BYTES } from "@/lib/market";
import { dirhamsToCentimes, percentToBps } from "@/lib/money";
import { isoNight } from "@/lib/pricing";
import { intField, str, type FormState } from "@/lib/quality/form-state";
import { staffToday } from "@/lib/server/admin/bookings";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { clearMarket, fetchMarket, importMarketCsv, saveMarketSettings } from "@/lib/server/market";
import { setManualNightPrices } from "@/lib/server/revenue/journal";
import { issueToolToken, revokeToolToken, saveToolName, setExternalPricing } from "@/lib/server/revenue/tool";
import { ID_RE } from "@/lib/server/schemas";

/**
 * Prix dynamique avancé (V2-4), associés only: manual night prices, market data and its weight, the external pricing
 * tool (name, import address, homes handed to it). Every action checks the session, the role and double
 * authentification again (requireAdminAction) and only touches the caller's organization (« introuvable » otherwise,
 * audited). Undo from the journal: undoBatchAction (./actions.ts).
 */

const bad = (e: unknown): { error: string } => {
  if (e instanceof AppError) return { error: e.message };
  throw e;
};
const texts = (a: { user: { locale?: Parameters<typeof staffMessages>[0] } }) => staffMessages(a.user.locale).dynamic.act;
const okId = (id: unknown): id is string => typeof id === "string" && ID_RE.test(id);
const today = () => isoNight(staffToday());
const done = (prev: FormState, message: string, prices = false): FormState => {
  if (prices) updateTag(TAGS.listings);
  refresh();
  return { message, saved: (prev.saved ?? 0) + 1 };
};

export async function setManualPricesAction(listingId: string, prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const t = texts(a);
  if (!okId(listingId)) return { error: t.listingNotFound };
  const priceCents = dirhamsToCentimes(str(form.get("price")));
  const minRaw = str(form.get("minNights")).trim();
  const minNights = minRaw ? intField(minRaw, 1, 60) : null;
  const reason = str(form.get("reason")).trim();
  if (priceCents === null || (minRaw && minNights === null) || !reason) return { error: t.manualInvalid };
  try {
    const r = await setManualNightPrices(a, listingId, { from: str(form.get("from")), to: str(form.get("to")), priceCents, minNights, reason }, today());
    return done(prev, plural(t.manualSaved, r.changed, a.user.locale), true);
  } catch (e) {
    return bad(e);
  }
}

export async function setExternalPricingAction(listingId: string, on: boolean, prev: FormState): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const t = texts(a);
  if (!okId(listingId)) return { error: t.listingNotFound };
  try {
    await setExternalPricing(a, listingId, on === true);
  } catch (e) {
    return bad(e);
  }
  return done(prev, on === true ? t.given : t.taken);
}

export async function saveMarketSettingsAction(prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const t = texts(a);
  const weightBps = percentToBps(str(form.get("weight")));
  const minSamples = intField(form.get("minSamples"), 1, 1000);
  const windowDays = intField(form.get("windowDays"), 0, 30);
  if (weightBps === null || weightBps > 10_000 || minSamples === null || windowDays === null) return { error: t.marketInvalid };
  try {
    await saveMarketSettings(a, { weightBps, minSamples, windowDays });
  } catch (e) {
    return bad(e);
  }
  return done(prev, t.marketSaved);
}

export async function importMarketCsvAction(prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const t = texts(a);
  const file = form.get("file");
  if (!(file instanceof Blob) || file.size === 0) return { error: t.noFile };
  if (file.size > MAX_CSV_BYTES) return { error: t.tooLarge };
  try {
    const r = await importMarketCsv(a, await file.text());
    const lines = r.errors.slice(0, 15).map((e) => `${e.line} (${e.field})`).join(", ");
    return done(prev, fill(t.imported, { rows: r.rows, errors: r.errors.length }) + (r.errors.length ? ` ${fill(t.importErrors, { lines })}${r.errors.length > 15 ? " …" : ""}` : ""));
  } catch (e) {
    if (e instanceof AppError && e.code === "MARKET_HEADER") return { error: fill(t.missingColumns, { columns: e.message.replace(/^[^:]*:\s*/, "").replace(/\.$/, "") }) };
    if (e instanceof AppError && e.code === "MARKET_TOO_LARGE") return { error: t.tooLarge };
    if (e instanceof AppError && e.code === "MARKET_EMPTY") return { error: t.badFile };
    return bad(e);
  }
}

export async function fetchMarketAction(prev: FormState): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const t = texts(a);
  try {
    const r = await fetchMarket(a, today());
    return done(prev, fill(t.fetched, { rows: r.rows }));
  } catch (e) {
    if (e instanceof AppError && e.code === "MARKET_PROVIDER_OFF") return { error: t.providerOff };
    return bad(e);
  }
}

export async function clearMarketAction(prev: FormState): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const r = await clearMarket(a);
  return done(prev, fill(texts(a).cleared, { n: r.deleted }));
}

export async function saveToolNameAction(prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  await saveToolName(a, str(form.get("name")));
  return done(prev, texts(a).toolSaved);
}

export async function issueToolTokenAction(prev: FormState): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  await issueToolToken(a);
  return done(prev, texts(a).tokenIssued);
}

export async function revokeToolTokenAction(prev: FormState): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  try {
    await revokeToolToken(a);
  } catch (e) {
    if (e instanceof AppError && e.code === "NO_TOKEN") return { error: texts(a).noToken };
    return bad(e);
  }
  return done(prev, texts(a).tokenRevoked);
}
