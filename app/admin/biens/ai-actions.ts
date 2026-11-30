"use server";

import { fill, plural, staffMessages } from "@/lib/i18n/staff";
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
  const t = staffMessages(a.user.locale).listings.ai.act;
  if (!okId(listingId)) return { error: t.notFound };
  const mode = str(form.get("mode")) === "write" ? "write" : "translate";
  const locales = form.getAll("locale").map(String);
  try {
    const r = await draftListingTexts(a, listingId, { mode, locales, instructions: str(form.get("instructions")) });
    refresh();
    return { message: `${plural(t.drafts, r.created, a.user.locale)}${r.failed ? fill(t.failed, { languages: plural(t.languages, r.failed, a.user.locale), error: r.error ?? "" }) : ""}.`, saved: (prev.saved ?? 0) + 1 };
  } catch (e) {
    return bad(e);
  }
}

export async function acceptListingDraftAction(draftId: string, prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction("/admin/biens").catch(bad);
  if ("error" in a) return a;
  const t = staffMessages(a.user.locale).listings.ai.act;
  if (!okId(draftId)) return { error: t.draftNotFound };
  try {
    const r = await acceptListingDraft(a, draftId, { title: str(form.get("title")), description: str(form.get("description")) });
    if (r.locale === "fr") updateTag(TAGS.listings);
    refresh();
    return { message: r.locale === "fr" ? t.acceptedFr : t.accepted, saved: (prev.saved ?? 0) + 1 };
  } catch (e) {
    return bad(e);
  }
}

export async function rejectListingDraftAction(draftId: string, prev: FormState): Promise<FormState> {
  const a = await requireAdminAction("/admin/biens").catch(bad);
  if ("error" in a) return a;
  const t = staffMessages(a.user.locale).listings.ai.act;
  if (!okId(draftId)) return { error: t.draftNotFound };
  try {
    await rejectListingDraft(a, draftId);
  } catch (e) {
    return bad(e);
  }
  refresh();
  return { message: t.rejected, saved: (prev.saved ?? 0) + 1 };
}
