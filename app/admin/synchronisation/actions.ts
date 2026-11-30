"use server";

import { fill, staffMessages } from "@/lib/i18n/staff";
import { requestStaffLocale } from "@/lib/server/request-locale";
import { refresh, updateTag } from "next/cache";
import { SYNC_PATH } from "@/lib/admin/sections";
import { TAGS } from "@/lib/data/repo";
import { requireAdminAction } from "@/lib/server/authz";
import { resolveConflict } from "@/lib/server/channels/conflicts";
import { AppError } from "@/lib/server/errors";
import { ID_RE } from "@/lib/server/schemas";
import type { ChannelFormState } from "../biens/channel-actions";

/** Synchronisation → Conflits (Lot 7), ADMIN only. Rules: lib/server/channels/conflicts.ts. */

/** The flash messages in the member's language (lib/i18n/staff `sync.act`), once the access check bound it. */
const T = () => staffMessages(requestStaffLocale()).sync.act;

export async function resolveConflictAction(conflictId: string, how: "REPLACE" | "DISMISS"): Promise<ChannelFormState> {
  let message: string;
  try {
    const a = await requireAdminAction(SYNC_PATH);
    if (typeof conflictId !== "string" || !ID_RE.test(conflictId) || (how !== "REPLACE" && how !== "DISMISS")) throw new AppError(404, "NOT_FOUND", T().conflictNotFound);
    const r = await resolveConflict(a, conflictId, how);
    message =
      how === "DISMISS"
        ? T().dismissed
        : r.cancelledSource && r.cancelledSource !== "DIRECT" && r.cancelledSource !== "OWNER"
          ? fill(T().replacedCancelToo, { source: staffMessages(requestStaffLocale()).bookings.source[r.cancelledSource] })
          : T().replaced;
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  updateTag(TAGS.availability);
  refresh();
  return { message };
}
