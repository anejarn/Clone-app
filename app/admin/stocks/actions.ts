"use server";

import { refresh } from "next/cache";
import { STOCKS_PATH } from "@/lib/admin/sections";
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
  if (typeof itemId !== "string" || !ID_RE.test(itemId)) return { error: "Article introuvable." };
  const q = intField(form.get("quantity"), 0, 100_000);
  if (q === null) return { error: "Quantité : un nombre entier." };
  try {
    const r = await countStock(access, itemId, q);
    refresh();
    return { message: r.low ? `Compté : à réapprovisionner${r.restockTaskId ? " (tâche créée dans Opérations)" : ""}.` : "Compté.", saved: (prev.saved ?? 0) + 1 };
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
}
