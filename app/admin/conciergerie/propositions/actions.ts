"use server";

import { refresh } from "next/cache";
import { UPSELL_PATH } from "@/lib/admin/sections";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { ID_RE } from "@/lib/server/schemas";
import { saveUpsellHomes, saveUpsellSettings } from "@/lib/server/upsell/admin";
import { parseUpsellSettingsForm } from "@/lib/upsell/form";

/**
 * « Ventes au bon moment » (Lot 9b), associés only: every action checks the session, the role and double
 * authentification again (requireAdminAction(UPSELL_PATH)) and touches only the caller's organization
 * (lib/server/upsell/admin.ts, which writes the audit trail).
 */

export interface UpsellFormState {
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
}

function failure(e: unknown): { error: string } {
  if (e instanceof AppError) return { error: e.message };
  throw e;
}

const strings = (form: FormData, name: string) => form.getAll(name).filter((v): v is string => typeof v === "string");

export async function saveUpsellSettingsAction(_prev: UpsellFormState, form: FormData): Promise<UpsellFormState> {
  const a = await requireAdminAction(UPSELL_PATH).catch(failure);
  if ("error" in a) return a;
  const parsed = parseUpsellSettingsForm(
    (n) => String(form.get(n) ?? ""),
    (n) => strings(form, n),
  );
  if (!parsed.ok) return { error: "Corrigez les champs signalés.", fieldErrors: parsed.fieldErrors };
  try {
    await saveUpsellSettings(a, parsed.input);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: "Réglages enregistrés." };
}

export async function saveUpsellHomesAction(_prev: UpsellFormState, form: FormData): Promise<UpsellFormState> {
  const a = await requireAdminAction(UPSELL_PATH).catch(failure);
  if ("error" in a) return a;
  const ids = [...new Set(strings(form, "home"))];
  if (ids.some((id) => !ID_RE.test(id))) return { error: "Bien introuvable." };
  try {
    const { changed } = await saveUpsellHomes(a, ids);
    refresh();
    return { message: changed ? `${changed} bien(s) mis à jour.` : "Aucun changement." };
  } catch (e) {
    return failure(e);
  }
}
