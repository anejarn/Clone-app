"use server";

import { refresh, updateTag } from "next/cache";
import { TAGS } from "@/lib/data/repo";
import { str, type FormState } from "@/lib/quality/form-state";
import { acceptListingDraft, draftListingTexts, rejectListingDraft } from "@/lib/server/ai/listing";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { ID_RE } from "@/lib/server/schemas";

/**
 * Biens → a home → « Textes (IA) » (Lot 13a), associés only: every action checks the session, the role and double
 * authentification again (requireAdminAction("/admin/biens")) and only touches the caller's organization.
 */

const bad = (e: unknown): { error: string } => {
  if (e instanceof AppError) return { error: e.message };
  throw e;
};
const okId = (id: unknown): id is string => typeof id === "string" && ID_RE.test(id);

export async function draftListingTextsAction(listingId: string, prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction("/admin/biens").catch(bad);
  if ("error" in a) return a;
  if (!okId(listingId)) return { error: "Logement introuvable." };
  const mode = str(form.get("mode")) === "write" ? "write" : "translate";
  const locales = form.getAll("locale").map(String);
  try {
    const r = await draftListingTexts(a, listingId, { mode, locales, instructions: str(form.get("instructions")) });
    refresh();
    return { message: `${r.created} brouillon${r.created > 1 ? "s" : ""} à relire${r.failed ? ` (${r.failed} langue${r.failed > 1 ? "s" : ""} en échec : ${r.error})` : ""}.`, saved: (prev.saved ?? 0) + 1 };
  } catch (e) {
    return bad(e);
  }
}

export async function acceptListingDraftAction(draftId: string, prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction("/admin/biens").catch(bad);
  if ("error" in a) return a;
  if (!okId(draftId)) return { error: "Brouillon introuvable." };
  try {
    const r = await acceptListingDraft(a, draftId, { title: str(form.get("title")), description: str(form.get("description")) });
    if (r.locale === "fr") updateTag(TAGS.listings);
    refresh();
    return { message: r.locale === "fr" ? "Texte accepté : la fiche est mise à jour." : "Texte accepté.", saved: (prev.saved ?? 0) + 1 };
  } catch (e) {
    return bad(e);
  }
}

export async function rejectListingDraftAction(draftId: string, prev: FormState): Promise<FormState> {
  const a = await requireAdminAction("/admin/biens").catch(bad);
  if ("error" in a) return a;
  if (!okId(draftId)) return { error: "Brouillon introuvable." };
  try {
    await rejectListingDraft(a, draftId);
  } catch (e) {
    return bad(e);
  }
  refresh();
  return { message: "Brouillon rejeté.", saved: (prev.saved ?? 0) + 1 };
}
