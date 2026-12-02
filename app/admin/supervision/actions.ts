"use server";

import { refresh } from "next/cache";
import { SUPERVISION_PATH } from "@/lib/admin/sections";
import { staffMessages } from "@/lib/i18n/staff";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { assignSupervisedTask } from "@/lib/server/operations/supervision";
import { ID_RE } from "@/lib/server/schemas";
import type { TaskActionState } from "../operations/actions";

/**
 * Supervision (associés, and agents on the homes they supervise): giving a task to a member of the team. The session,
 * the role and double authentification are checked again; the task must be one of the caller's supervised homes
 * (lib/server/operations/supervision.ts) — anything else is « Tâche introuvable ».
 */
export async function assignSupervisedTaskAction(taskId: string, _prev: TaskActionState, form: FormData): Promise<TaskActionState> {
  let access;
  try {
    access = await requireAdminAction(SUPERVISION_PATH);
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  const t = staffMessages(access.user.locale).operations.act;
  if (typeof taskId !== "string" || !ID_RE.test(taskId)) return { error: t.notFound };
  const raw = form.get("assigneeId");
  const assigneeId = typeof raw === "string" && raw !== "" ? raw : null;
  if (assigneeId !== null && !ID_RE.test(assigneeId)) return { error: t.chooseMember };
  try {
    await assignSupervisedTask(access, taskId, assigneeId);
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  refresh();
  return { message: assigneeId ? t.assigned : t.unassigned };
}
