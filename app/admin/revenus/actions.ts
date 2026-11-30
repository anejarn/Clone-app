"use server";

import { fill, plural, staffMessages } from "@/lib/i18n/staff";
import { refresh, updateTag } from "next/cache";
import { REVENUE_PATH } from "@/lib/admin/sections";
import { TAGS } from "@/lib/data/repo";
import type { RevenueEventCategory } from "@/lib/generated/prisma/enums";
import { dirhamsToCentimes, percentToBps } from "@/lib/money";
import { isoNight } from "@/lib/pricing";
import { str, type FormState } from "@/lib/quality/form-state";
import { EVENT_CATEGORY_LABEL } from "@/lib/revenue";
import { parseParamsForm, signedDirhamsToCentimes, signedPercentToBps } from "@/lib/revenue/form";
import { staffToday } from "@/lib/server/admin/bookings";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { acceptAllSuggestions, acceptSuggestions, refreshSuggestionsAs, rejectSuggestions, runAutoPricing, undoBatch } from "@/lib/server/revenue/apply";
import { addProvisionalEvents, createRevenueEvent, deleteRevenueEvent, removeRevenueListing, saveRevenueListing, saveRevenueParams, updateRevenueEvent, type RevenueEventInputForm } from "@/lib/server/revenue/settings";
import { ID_RE } from "@/lib/server/schemas";

/**
 * Gestion des revenus (Lot 12), associés only: parameters, each home's floor / ceiling / mode, suggestions accepted or
 * rejected (one by one or all at once), the automatic mode on demand, undo, the calendar of events. Every action
 * checks the session, the role and double authentification again (requireAdminAction) and only touches the caller's
 * organization (lib/server/revenue/: « introuvable » otherwise, audited).
 */

const bad = (e: unknown): { error: string } => {
  if (e instanceof AppError) return { error: e.message };
  throw e;
};
/** The flash messages in the member's language (lib/i18n/staff `revenue.act`). */
const texts = (a: { user: { locale?: Parameters<typeof staffMessages>[0] } }) => staffMessages(a.user.locale).revenue.act;
const okId = (id: unknown): id is string => typeof id === "string" && ID_RE.test(id);
const UUID_RE = /^[0-9a-f-]{36}$/;
const today = () => isoNight(staffToday());
const done = (prev: FormState, message: string, prices = false): FormState => {
  // Prices show on the public site (cached rows): refresh them after a price change.
  if (prices) updateTag(TAGS.listings);
  refresh();
  return { message, saved: (prev.saved ?? 0) + 1 };
};

export async function saveRevenueParamsAction(prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const t = texts(a);
  const parsed = parseParamsForm((k) => str(form.get(k)));
  if (!parsed.ok) return { error: t.badParams };
  try {
    await saveRevenueParams(a, parsed.params);
  } catch (e) {
    return bad(e);
  }
  return done(prev, t.paramsSaved);
}

export async function saveRevenueHomeAction(listingId: string, prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const t = texts(a);
  if (!okId(listingId)) return { error: t.listingNotFound };
  const floorCents = dirhamsToCentimes(str(form.get("floor")));
  const ceilingCents = dirhamsToCentimes(str(form.get("ceiling")));
  const cap = percentToBps(str(form.get("cap")));
  const mode = str(form.get("mode"));
  if (floorCents === null || ceilingCents === null) return { error: t.bounds };
  if (cap === null) return { error: t.cap };
  if (mode !== "SUGGEST" && mode !== "AUTO") return { error: t.mode };
  try {
    await saveRevenueListing(a, listingId, { floorCents, ceilingCents, mode, maxDailyChangeBps: cap });
  } catch (e) {
    return bad(e);
  }
  return done(prev, mode === "AUTO" ? t.savedAuto : t.saved);
}

export async function removeRevenueHomeAction(listingId: string, prev: FormState): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const t = texts(a);
  if (!okId(listingId)) return { error: t.listingNotFound };
  try {
    const r = await removeRevenueListing(a, listingId, today());
    return done(prev, fill(t.removed, { n: r.nights }), r.nights > 0);
  } catch (e) {
    return bad(e);
  }
}

export async function refreshSuggestionsAction(listingId: string, prev: FormState): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const t = texts(a);
  if (listingId && !okId(listingId)) return { error: t.listingNotFound };
  try {
    const r = await refreshSuggestionsAs(a, today(), listingId || undefined);
    return done(prev, plural(t.refreshed, r.suggestions, a.user.locale));
  } catch (e) {
    return bad(e);
  }
}

/** « Accepter » / « Refuser » the ticked suggestions, or « Tout accepter » for the home (the button pressed: decision). */
export async function decideSuggestionsAction(listingId: string, prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const t = texts(a);
  if (!okId(listingId)) return { error: t.listingNotFound };
  const decision = str(form.get("decision"));
  const ids = form.getAll("ids").filter(okId);
  try {
    if (decision === "accept-all") {
      const r = await acceptAllSuggestions(a, listingId, today());
      return done(prev, plural(t.accepted, r.accepted, a.user.locale), true);
    }
    if (decision === "accept") {
      const r = await acceptSuggestions(a, ids, today());
      return done(prev, plural(t.accepted, r.accepted, a.user.locale), true);
    }
    if (decision === "reject") {
      const r = await rejectSuggestions(a, ids);
      return done(prev, plural(t.rejected, r.rejected, a.user.locale));
    }
    return { error: t.unknown };
  } catch (e) {
    return bad(e);
  }
}

/** Runs the automatic mode now for the organization's homes in AUTO mode not yet run today (as the worker would). */
export async function runAutoNowAction(prev: FormState): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const t = texts(a);
  const r = await runAutoPricing(today(), { organizationId: a.organizationId });
  return done(prev, r.homes ? plural(t.autoApplied, r.nights, a.user.locale) : t.autoNothing, r.nights > 0);
}

export async function undoBatchAction(batchId: string, prev: FormState): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const t = texts(a);
  if (typeof batchId !== "string" || !UUID_RE.test(batchId)) return { error: t.batchNotFound };
  try {
    const r = await undoBatch(a, batchId, today());
    return done(prev, plural(t.undone, r.undone, a.user.locale), true);
  } catch (e) {
    return bad(e);
  }
}

// ---------- Events ----------

function eventForm(form: FormData, t: ReturnType<typeof texts>): RevenueEventInputForm | { error: string } {
  const category = str(form.get("category")) as RevenueEventCategory;
  if (!Object.hasOwn(EVENT_CATEGORY_LABEL, category)) return { error: t.category };
  const type = str(form.get("type"));
  const value = str(form.get("value"));
  let adjustment: RevenueEventInputForm["adjustment"];
  if (type === "PERCENT") {
    const bps = signedPercentToBps(value);
    if (bps === null) return { error: t.percent };
    adjustment = { type, bps };
  } else if (type === "FIXED") {
    const cents = signedDirhamsToCentimes(value);
    if (cents === null) return { error: t.amount };
    adjustment = { type, cents };
  } else return { error: t.type };
  return { name: str(form.get("name")), category, startDate: str(form.get("startDate")), endDate: str(form.get("endDate")), adjustment, toVerify: form.get("toVerify") === "on", notes: str(form.get("notes")) };
}

export async function createRevenueEventAction(prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const t = texts(a);
  const input = eventForm(form, t);
  if ("error" in input) return input;
  try {
    await createRevenueEvent(a, input);
  } catch (e) {
    return bad(e);
  }
  return done(prev, t.eventAdded);
}

export async function updateRevenueEventAction(id: string, prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const t = texts(a);
  if (!okId(id)) return { error: t.eventNotFound };
  const input = eventForm(form, t);
  if ("error" in input) return input;
  try {
    await updateRevenueEvent(a, id, input);
  } catch (e) {
    return bad(e);
  }
  return done(prev, t.eventChanged);
}

export async function deleteRevenueEventAction(id: string, prev: FormState): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const t = texts(a);
  if (!okId(id)) return { error: t.eventNotFound };
  try {
    await deleteRevenueEvent(a, id);
  } catch (e) {
    return bad(e);
  }
  return done(prev, t.eventDeleted);
}

export async function addProvisionalEventsAction(prev: FormState): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const t = texts(a);
  const r = await addProvisionalEvents(a.organizationId, a.user.id);
  return done(prev, r.added ? fill(t.provisionalAdded, { n: r.added }) : t.provisionalExists);
}
