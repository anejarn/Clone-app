"use server";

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
  const parsed = parseParamsForm((k) => str(form.get(k)));
  if (!parsed.ok) return { error: "Corrigez les valeurs signalées (pourcentages entre −90 et +500, jours entiers)." };
  try {
    await saveRevenueParams(a, parsed.params);
  } catch (e) {
    return bad(e);
  }
  return done(prev, "Paramètres enregistrés. Recalculez les suggestions pour les appliquer.");
}

export async function saveRevenueHomeAction(listingId: string, prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  if (!okId(listingId)) return { error: "Logement introuvable." };
  const floorCents = dirhamsToCentimes(str(form.get("floor")));
  const ceilingCents = dirhamsToCentimes(str(form.get("ceiling")));
  const cap = percentToBps(str(form.get("cap")));
  const mode = str(form.get("mode"));
  if (floorCents === null || ceilingCents === null) return { error: "Indiquez le prix plancher et le prix plafond en MAD." };
  if (cap === null) return { error: "Indiquez la variation maximale par jour en %." };
  if (mode !== "SUGGEST" && mode !== "AUTO") return { error: "Choisissez le mode." };
  try {
    await saveRevenueListing(a, listingId, { floorCents, ceilingCents, mode, maxDailyChangeBps: cap });
  } catch (e) {
    return bad(e);
  }
  return done(prev, mode === "AUTO" ? "Réglages enregistrés : mode automatique." : "Réglages enregistrés.");
}

export async function removeRevenueHomeAction(listingId: string, prev: FormState): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  if (!okId(listingId)) return { error: "Logement introuvable." };
  try {
    const r = await removeRevenueListing(a, listingId, today());
    return done(prev, `Logement retiré de la gestion des revenus (${r.nights} prix de nuit retirés).`, r.nights > 0);
  } catch (e) {
    return bad(e);
  }
}

export async function refreshSuggestionsAction(listingId: string, prev: FormState): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  if (listingId && !okId(listingId)) return { error: "Logement introuvable." };
  try {
    const r = await refreshSuggestionsAs(a, today(), listingId || undefined);
    return done(prev, `Suggestions recalculées : ${r.suggestions} nuit${r.suggestions > 1 ? "s" : ""} à valider.`);
  } catch (e) {
    return bad(e);
  }
}

/** « Accepter » / « Refuser » the ticked suggestions, or « Tout accepter » for the home (the button pressed: decision). */
export async function decideSuggestionsAction(listingId: string, prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  if (!okId(listingId)) return { error: "Logement introuvable." };
  const decision = str(form.get("decision"));
  const ids = form.getAll("ids").filter(okId);
  try {
    if (decision === "accept-all") {
      const r = await acceptAllSuggestions(a, listingId, today());
      return done(prev, `${r.accepted} suggestion${r.accepted > 1 ? "s" : ""} acceptée${r.accepted > 1 ? "s" : ""}.`, true);
    }
    if (decision === "accept") {
      const r = await acceptSuggestions(a, ids, today());
      return done(prev, `${r.accepted} suggestion${r.accepted > 1 ? "s" : ""} acceptée${r.accepted > 1 ? "s" : ""}.`, true);
    }
    if (decision === "reject") {
      const r = await rejectSuggestions(a, ids);
      return done(prev, `${r.rejected} suggestion${r.rejected > 1 ? "s" : ""} refusée${r.rejected > 1 ? "s" : ""}.`);
    }
    return { error: "Action inconnue." };
  } catch (e) {
    return bad(e);
  }
}

/** Runs the automatic mode now for the organization's homes in AUTO mode not yet run today (as the worker would). */
export async function runAutoNowAction(prev: FormState): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const r = await runAutoPricing(today(), { organizationId: a.organizationId });
  return done(prev, r.homes ? `Mode automatique appliqué : ${r.nights} nuit${r.nights > 1 ? "s" : ""} modifiée${r.nights > 1 ? "s" : ""}.` : "Rien à appliquer : le mode automatique a déjà tourné aujourd'hui.", r.nights > 0);
}

export async function undoBatchAction(batchId: string, prev: FormState): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  if (typeof batchId !== "string" || !UUID_RE.test(batchId)) return { error: "Modification introuvable." };
  try {
    const r = await undoBatch(a, batchId, today());
    return done(prev, `Modification annulée (${r.undone} nuit${r.undone > 1 ? "s" : ""}).`, true);
  } catch (e) {
    return bad(e);
  }
}

// ---------- Events ----------

function eventForm(form: FormData): RevenueEventInputForm | { error: string } {
  const category = str(form.get("category")) as RevenueEventCategory;
  if (!Object.hasOwn(EVENT_CATEGORY_LABEL, category)) return { error: "Choisissez une catégorie." };
  const type = str(form.get("type"));
  const value = str(form.get("value"));
  let adjustment: RevenueEventInputForm["adjustment"];
  if (type === "PERCENT") {
    const bps = signedPercentToBps(value);
    if (bps === null) return { error: "Indiquez l'ajustement en % (par exemple 15 ou -10)." };
    adjustment = { type, bps };
  } else if (type === "FIXED") {
    const cents = signedDirhamsToCentimes(value);
    if (cents === null) return { error: "Indiquez le montant par nuit en MAD (par exemple 300 ou -200)." };
    adjustment = { type, cents };
  } else return { error: "Choisissez le type d'ajustement." };
  return { name: str(form.get("name")), category, startDate: str(form.get("startDate")), endDate: str(form.get("endDate")), adjustment, toVerify: form.get("toVerify") === "on", notes: str(form.get("notes")) };
}

export async function createRevenueEventAction(prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const input = eventForm(form);
  if ("error" in input) return input;
  try {
    await createRevenueEvent(a, input);
  } catch (e) {
    return bad(e);
  }
  return done(prev, "Événement ajouté.");
}

export async function updateRevenueEventAction(id: string, prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  if (!okId(id)) return { error: "Événement introuvable." };
  const input = eventForm(form);
  if ("error" in input) return input;
  try {
    await updateRevenueEvent(a, id, input);
  } catch (e) {
    return bad(e);
  }
  return done(prev, "Événement modifié.");
}

export async function deleteRevenueEventAction(id: string, prev: FormState): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  if (!okId(id)) return { error: "Événement introuvable." };
  try {
    await deleteRevenueEvent(a, id);
  } catch (e) {
    return bad(e);
  }
  return done(prev, "Événement supprimé.");
}

export async function addProvisionalEventsAction(prev: FormState): Promise<FormState> {
  const a = await requireAdminAction(REVENUE_PATH).catch(bad);
  if ("error" in a) return a;
  const r = await addProvisionalEvents(a.organizationId, a.user.id);
  return done(prev, r.added ? `${r.added} événements ajoutés (liste provisoire, dates à vérifier).` : "La liste provisoire est déjà là.");
}
