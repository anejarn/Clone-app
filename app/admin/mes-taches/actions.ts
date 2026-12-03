"use server";

import { refresh } from "next/cache";
import { MY_TASKS_PATH } from "@/lib/admin/sections";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { addTaskPhoto, completeTask, deleteTaskPhoto, setItemChecked, startTask } from "@/lib/server/operations/tasks";
import { revealTaskSecrets, type RevealedSecrets } from "@/lib/server/guide/admin";
import { fill, staffMessages } from "@/lib/i18n/staff";
import { parsePosition } from "@/lib/operations/geo";
import { ID_RE } from "@/lib/server/schemas";
import { MAX_PHOTO_BYTES } from "@/lib/storage/images";

/**
 * Mes tâches (ADMIN and AGENT): working on a task — start it, tick its items, add or remove photos, finish it.
 * Every action checks the session, the role and double authentification again (requireAdminAction); an agent only
 * reaches the tasks assigned to them, an associé every task of the organization (lib/server/operations/tasks.ts):
 * anything else is "Tâche introuvable.". Small actions, one change each, so the page can later queue them while
 * offline (Ma journée).
 */

export interface WorkResult {
  error?: string;
  message?: string;
}

/** The flash messages in the member's language (lib/i18n/staff); errors from lib/server stay French for now. */
const texts = (access: { user: { locale?: Parameters<typeof staffMessages>[0] } }) => staffMessages(access.user.locale).work;
const validIds = (...ids: unknown[]) => ids.every((id) => typeof id === "string" && ID_RE.test(id));

function failure(e: unknown): { error: string } {
  if (e instanceof AppError) return { error: e.message };
  throw e;
}

async function run(fn: () => Promise<unknown>, message?: string): Promise<WorkResult> {
  try {
    await fn();
  } catch (e) {
    return failure(e);
  }
  refresh();
  return message ? { message } : {};
}

/** `position`: the phone's reading when the button was pressed (pointage GPS), or nothing — never required. */
export async function startTaskAction(taskId: string, position?: unknown): Promise<WorkResult> {
  const access = await requireAdminAction(MY_TASKS_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!validIds(taskId)) return { error: t.notFound };
  return run(() => startTask(access, taskId, parsePosition(position)), t.started);
}

export async function toggleItemAction(taskId: string, itemId: string, checked: boolean): Promise<WorkResult> {
  const access = await requireAdminAction(MY_TASKS_PATH).catch(failure);
  if ("error" in access) return access;
  if (!validIds(taskId, itemId)) return { error: texts(access).notFound };
  return run(() => setItemChecked(access, taskId, itemId, checked === true));
}

/** One photo per call, for one item. */
export async function uploadTaskPhotoAction(taskId: string, itemId: string, form: FormData): Promise<WorkResult> {
  const access = await requireAdminAction(MY_TASKS_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!validIds(taskId, itemId)) return { error: t.notFound };
  const file = form.get("photo");
  if (!(file instanceof File) || file.size === 0) return { error: t.choosePhoto };
  if (file.size > MAX_PHOTO_BYTES) return { error: fill(t.tooHeavy, { mb: MAX_PHOTO_BYTES / 1024 / 1024 }) };
  const bytes = new Uint8Array(await file.arrayBuffer());
  return run(() => addTaskPhoto(access, taskId, itemId, bytes), t.photoSaved);
}

export async function deleteTaskPhotoAction(taskId: string, photoId: string): Promise<WorkResult> {
  const access = await requireAdminAction(MY_TASKS_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!validIds(taskId, photoId)) return { error: t.notFound };
  return run(() => deleteTaskPhoto(access, taskId, photoId), t.photoDeleted);
}

export async function completeTaskAction(taskId: string, position?: unknown): Promise<WorkResult> {
  const access = await requireAdminAction(MY_TASKS_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!validIds(taskId)) return { error: t.notFound };
  return run(() => completeTask(access, taskId, parsePosition(position)), t.finished);
}

/**
 * The access codes and Wi-Fi password of the task's home, shown to whoever does the task (audited « guide.secrets_revealed »):
 * an agent only for a task assigned to them today or tomorrow, neither cancelled nor done; an associé for any task
 * that isn't cancelled (lib/server/guide/admin.ts, canRevealForTask). Never kept on the phone.
 */
export async function revealTaskCodesAction(taskId: string): Promise<{ error?: string; secrets?: RevealedSecrets }> {
  const access = await requireAdminAction(MY_TASKS_PATH).catch(failure);
  if ("error" in access) return access;
  if (typeof taskId !== "string" || !ID_RE.test(taskId)) return { error: texts(access).notFound };
  try {
    return { secrets: await revealTaskSecrets(access, taskId) };
  } catch (e) {
    return failure(e);
  }
}
