"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { INSPECTIONS_PATH } from "@/lib/admin/sections";
import { str, type FormState } from "@/lib/quality/form-state";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { completeInspection, recordCheck, startInspection } from "@/lib/server/quality/inspections";
import { ID_RE } from "@/lib/server/schemas";
import { MAX_PHOTO_BYTES } from "@/lib/storage/images";
import { fill, staffMessages } from "@/lib/i18n/staff";

/**
 * Inspections (Lot 11), agents and associés: start an inspection of a home, check each room (photo, conform or not,
 * note), finish it. An agent only touches their own inspections (lib/server/quality/inspections.ts).
 */

const bad = (e: unknown): { error: string } => {
  if (e instanceof AppError) return { error: e.message };
  throw e;
};
const texts = (access: { user: { locale?: Parameters<typeof staffMessages>[0] } }) => staffMessages(access.user.locale).inspections;
const ok = (id: unknown): id is string => typeof id === "string" && ID_RE.test(id);

export async function startInspectionAction(_prev: FormState, form: FormData): Promise<FormState> {
  const access = await requireAdminAction(INSPECTIONS_PATH).catch(bad);
  if ("error" in access) return access;
  const listingId = str(form.get("listingId"));
  const taskId = str(form.get("taskId"));
  if (!ok(listingId)) return { error: texts(access).chooseHome };
  let id: string;
  try {
    ({ id } = await startInspection(access, listingId, ok(taskId) ? taskId : null));
  } catch (e) {
    return bad(e);
  }
  redirect(`/admin/inspections/${id}`);
}

export async function recordCheckAction(inspectionId: string, roomId: string, prev: FormState, form: FormData): Promise<FormState> {
  const access = await requireAdminAction(INSPECTIONS_PATH).catch(bad);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(inspectionId) || !ok(roomId)) return { error: t.notFound };
  const v = str(form.get("conforms"));
  const file = form.get("photo");
  if (file instanceof File && file.size > MAX_PHOTO_BYTES) return { error: fill(t.photoTooLarge, { mb: MAX_PHOTO_BYTES / 1024 / 1024 }) };
  try {
    await recordCheck(access, inspectionId, roomId, { conforms: v === "yes" ? true : v === "no" ? false : null, note: str(form.get("note")) }, file instanceof File && file.size > 0 ? new Uint8Array(await file.arrayBuffer()) : null);
  } catch (e) {
    return bad(e);
  }
  refresh();
  return { message: t.roomSaved, saved: (prev.saved ?? 0) + 1 };
}

export async function completeInspectionAction(inspectionId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const access = await requireAdminAction(INSPECTIONS_PATH).catch(bad);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(inspectionId)) return { error: t.notFound };
  try {
    const { score } = await completeInspection(access, inspectionId, str(form.get("notes")));
    refresh();
    return { message: fill(t.finished, { score }) };
  } catch (e) {
    return bad(e);
  }
}
