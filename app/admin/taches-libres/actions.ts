"use server";

import { refresh } from "next/cache";
import { FREE_TASKS_PATH } from "@/lib/admin/sections";
import { staffMessages } from "@/lib/i18n/staff";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { claimTask } from "@/lib/server/operations/tasks";
import { ID_RE } from "@/lib/server/schemas";

export interface ClaimState {
  error?: string;
  message?: string;
}

/**
 * « Tâches à prendre »: the caller (associé or agent, session, role and double authentification checked again) takes
 * a free task of their organization for themselves. First come, first served (lib/server/operations/tasks.ts, claimTask).
 */
export async function claimTaskAction(taskId: string): Promise<ClaimState> {
  let access;
  try {
    access = await requireAdminAction(FREE_TASKS_PATH);
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  const s = staffMessages(access.user.locale).supervision;
  if (typeof taskId !== "string" || !ID_RE.test(taskId)) return { error: s.notFound };
  try {
    await claimTask(access, taskId);
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  refresh();
  return { message: s.taken };
}
