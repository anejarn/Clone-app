"use server";

import { fill, staffMessages } from "@/lib/i18n/staff";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { QUALITY_PATH } from "@/lib/admin/sections";
import type { EquipmentKind, MandateType, StockCategory } from "@/lib/generated/prisma/enums";
import { dirhamsToCentimes, percentToBps } from "@/lib/money";
import { intField, str, type FormState } from "@/lib/quality/form-state";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { addRoom, deleteRoom, drawSpotCheck, setReferencePhoto, updateRoom } from "@/lib/server/quality/inspections";
import { addPlan, deletePlan, updatePlan, type PlanInput } from "@/lib/server/quality/maintenance";
import { cancelTermination, saveMandate } from "@/lib/server/quality/mandates";
import { runQualityScores } from "@/lib/server/quality/score";
import { saveQualitySettings } from "@/lib/server/quality/settings";
import { addStockItem, deleteStockItem } from "@/lib/server/quality/stocks";
import { ID_RE } from "@/lib/server/schemas";
import { MAX_PHOTO_BYTES } from "@/lib/storage/images";

/**
 * Qualité (Lot 11), associés only: the organization's parameters, each home's mandate, rooms and reference photos,
 * maintenance plans and stock items, the random spot-check, a quality computation on demand. Every action checks the
 * session, the role and double authentification again (requireAdminAction) and only touches the caller's
 * organization (lib/server/quality/: « introuvable » otherwise, audited).
 */

const bad = (e: unknown): { error: string } => {
  if (e instanceof AppError) return { error: e.message };
  throw e;
};
const ok = (id: unknown): id is string => typeof id === "string" && ID_RE.test(id);
/** The flash messages in the member's language (lib/i18n/staff `quality.act`). */
const texts = (a: { user: { locale?: Parameters<typeof staffMessages>[0] } }) => staffMessages(a.user.locale).quality.act;
const done = (prev: FormState, message: string): FormState => {
  refresh();
  return { message, saved: (prev.saved ?? 0) + 1 };
};

export async function saveQualitySettingsAction(prev: FormState, form: FormData): Promise<FormState> {
  const access = await requireAdminAction(QUALITY_PATH).catch(bad);
  if ("error" in access) return access;
  const t = texts(access);
  const full = percentToBps(str(form.get("fullCommission")));
  const remote = percentToBps(str(form.get("remoteCommission")));
  const notice = intField(form.get("noticeDays"), 0, 180);
  const below = intField(form.get("alertBelow"), 0, 100);
  const drop = intField(form.get("dropPoints"), 1, 100);
  if (full === null || remote === null || notice === null || below === null || drop === null) return { error: t.badSettings };
  // The default approval threshold of rebilled expenses, in dirhams; empty = none.
  const approvalTyped = str(form.get("approvalDefault")).trim();
  const approvalDefault = approvalTyped ? dirhamsToCentimes(approvalTyped) : null;
  if (approvalTyped && approvalDefault === null) return { error: t.badApprovalDefault };
  try {
    await saveQualitySettings(access, { defaultCommissionBps: full, remoteCommissionBps: remote, mandateNoticeDays: notice, qualityAlertBelow: below, qualityDropPoints: drop, expenseApprovalDefaultCents: approvalDefault });
  } catch (e) {
    return bad(e);
  }
  return done(prev, t.settingsSaved);
}

export async function saveMandateAction(listingId: string, prev: FormState, form: FormData): Promise<FormState> {
  const access = await requireAdminAction(QUALITY_PATH).catch(bad);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(listingId)) return { error: t.listingNotFound };
  const type = str(form.get("type")) as MandateType;
  const typed = str(form.get("commission")).trim();
  const commissionBps = typed ? percentToBps(typed) : null;
  if (typed && commissionBps === null) return { error: t.badCommission };
  // « Offre de lancement »: both fields empty = none.
  const introTyped = str(form.get("introCommission")).trim();
  const introBps = introTyped ? percentToBps(introTyped) : null;
  if (introTyped && introBps === null) return { error: t.badIntro };
  const introEndsOn = str(form.get("introEndsOn")).trim() || null;
  try {
    await saveMandate(access, listingId, { type, commissionBps, ownerNameListing: form.get("ownerNameListing") === "on", startsOn: str(form.get("startsOn")) || null, intro: introTyped || introEndsOn ? { commissionBps: introBps, endsOn: introEndsOn } : null });
  } catch (e) {
    return bad(e);
  }
  return done(prev, t.mandateSaved);
}

export async function cancelTerminationAction(mandateId: string, prev: FormState): Promise<FormState> {
  const access = await requireAdminAction(QUALITY_PATH).catch(bad);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(mandateId)) return { error: t.mandateNotFound };
  try {
    await cancelTermination(access, mandateId);
  } catch (e) {
    return bad(e);
  }
  return done(prev, t.terminationCancelled);
}

const roomInput = (form: FormData) => ({ name: str(form.get("name")), instructions: str(form.get("instructions")) });

export async function addRoomAction(listingId: string, prev: FormState, form: FormData): Promise<FormState> {
  const access = await requireAdminAction(QUALITY_PATH).catch(bad);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(listingId)) return { error: t.listingNotFound };
  try {
    await addRoom(access, listingId, roomInput(form));
  } catch (e) {
    return bad(e);
  }
  return done(prev, t.roomAdded);
}

export async function updateRoomAction(roomId: string, prev: FormState, form: FormData): Promise<FormState> {
  const access = await requireAdminAction(QUALITY_PATH).catch(bad);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(roomId)) return { error: t.roomNotFound };
  try {
    await updateRoom(access, roomId, roomInput(form));
    const file = form.get("photo");
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_PHOTO_BYTES) return { error: fill(t.photoTooBig, { max: MAX_PHOTO_BYTES / 1024 / 1024 }) };
      await setReferencePhoto(access, roomId, new Uint8Array(await file.arrayBuffer()));
    }
  } catch (e) {
    return bad(e);
  }
  return done(prev, t.roomSaved);
}

export async function deleteRoomAction(roomId: string, prev: FormState): Promise<FormState> {
  const access = await requireAdminAction(QUALITY_PATH).catch(bad);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(roomId)) return { error: t.roomNotFound };
  try {
    await deleteRoom(access, roomId);
  } catch (e) {
    return bad(e);
  }
  return done(prev, t.roomDeleted);
}

function planInput(form: FormData): PlanInput | null {
  const intervalDays = intField(form.get("intervalDays"), 1, 3660);
  const leadDays = intField(form.get("leadDays"), 0, 90, 7);
  if (intervalDays === null || leadDays === null) return null;
  return { equipment: str(form.get("equipment")) as EquipmentKind, label: str(form.get("label")), intervalDays, leadDays, nextDueOn: str(form.get("nextDueOn")), notes: str(form.get("notes")), active: form.get("active") !== "off" };
}

export async function addPlanAction(listingId: string, prev: FormState, form: FormData): Promise<FormState> {
  const access = await requireAdminAction(QUALITY_PATH).catch(bad);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(listingId)) return { error: t.listingNotFound };
  const input = planInput(form);
  if (!input) return { error: t.badPlan };
  try {
    await addPlan(access, listingId, input);
  } catch (e) {
    return bad(e);
  }
  return done(prev, t.planAdded);
}

export async function updatePlanAction(planId: string, prev: FormState, form: FormData): Promise<FormState> {
  const access = await requireAdminAction(QUALITY_PATH).catch(bad);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(planId)) return { error: t.planNotFound };
  const input = planInput(form);
  if (!input) return { error: t.badPlan };
  try {
    await updatePlan(access, planId, input);
  } catch (e) {
    return bad(e);
  }
  return done(prev, t.planSaved);
}

export async function deletePlanAction(planId: string, prev: FormState): Promise<FormState> {
  const access = await requireAdminAction(QUALITY_PATH).catch(bad);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(planId)) return { error: t.planNotFound };
  try {
    await deletePlan(access, planId);
  } catch (e) {
    return bad(e);
  }
  return done(prev, t.planDeleted);
}

export async function addStockItemAction(listingId: string, prev: FormState, form: FormData): Promise<FormState> {
  const access = await requireAdminAction(QUALITY_PATH).catch(bad);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(listingId)) return { error: t.listingNotFound };
  const quantity = intField(form.get("quantity"), 0, 100_000, 0);
  const minQuantity = intField(form.get("minQuantity"), 0, 100_000, 0);
  if (quantity === null || minQuantity === null) return { error: t.badQuantities };
  try {
    await addStockItem(access, listingId, { name: str(form.get("name")), category: (str(form.get("category")) || "OTHER") as StockCategory, unit: str(form.get("unit")), minQuantity, quantity });
  } catch (e) {
    return bad(e);
  }
  return done(prev, t.itemAdded);
}

export async function deleteStockItemAction(itemId: string, prev: FormState): Promise<FormState> {
  const access = await requireAdminAction(QUALITY_PATH).catch(bad);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(itemId)) return { error: t.itemNotFound };
  try {
    await deleteStockItem(access, itemId);
  } catch (e) {
    return bad(e);
  }
  return done(prev, t.itemDeleted);
}

export async function drawSpotCheckAction(): Promise<FormState> {
  const access = await requireAdminAction(QUALITY_PATH).catch(bad);
  if ("error" in access) return access;
  let id: string;
  try {
    ({ id } = await drawSpotCheck(access));
  } catch (e) {
    return bad(e);
  }
  redirect(`/admin/inspections/${id}`);
}

export async function computeScoresAction(prev: FormState): Promise<FormState> {
  const access = await requireAdminAction(QUALITY_PATH).catch(bad);
  if ("error" in access) return access;
  const t = texts(access);
  const r = await runQualityScores(undefined, { organizationId: access.organizationId });
  return done(prev, `${fill(t.scores, { homes: r.homes })}${r.alerts ? fill(t.alerts, { n: r.alerts }) : ""}.`);
}
