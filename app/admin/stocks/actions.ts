"use server";

import { refresh } from "next/cache";
import { STOCKS_PATH } from "@/lib/admin/sections";
import { staffMessages } from "@/lib/i18n/staff";
import { intField, type FormState } from "@/lib/quality/form-state";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { countStock } from "@/lib/server/quality/stocks";
import { ID_RE } from "@/lib/server/schemas";

/** Stocks (Lot 11): the team (agents and associés) counts a consumable; at or below its minimum a restock task is created. */
export async function countStockAction(itemId: string, prev: FormState, form: FormData): Promise<FormState> {
  const access = await requireAdminAction(STOCKS_PATH).catch((e: unknown): { error: string } => {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  });
  if ("error" in access) return access;
  const t = staffMessages(access.user.locale).stocks;
  if (typeof itemId !== "string" || !ID_RE.test(itemId)) return { error: t.notFound };
  const q = intField(form.get("quantity"), 0, 100_000);
  if (q === null) return { error: t.badQuantity };
  try {
    const r = await countStock(access, itemId, q);
    refresh();
    return { message: r.low ? (r.restockTaskId ? t.countedLowTask : t.countedLow) : t.counted, saved: (prev.saved ?? 0) + 1 };
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
}
