"use server";

import { fill, plural, staffMessages } from "@/lib/i18n/staff";
import { refresh, updateTag } from "next/cache";
import { TAGS } from "@/lib/data/repo";
import { str, type FormState } from "@/lib/quality/form-state";
import { LISTING_DESCRIPTION_MAX, LISTING_TITLE_MAX } from "@/lib/ai/prompts";
import { GUEST_LOCALES, isGuestLocale } from "@/lib/i18n/locales";
import { acceptListingDraft, draftListingTexts, rejectListingDraft, saveListingTranslations, type ListingTranslations } from "@/lib/server/ai/listing";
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
    // The public site shows the French fiche and the accepted texts of the other guest languages.
    if (r.locale === "fr" || isGuestLocale(r.locale)) updateTag(TAGS.listings);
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

/** « Traductions »: the title and description typed by the team in the six other guest languages. */
export async function saveListingTranslationsAction(listingId: string, prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction("/admin/biens").catch(bad);
  if ("error" in a) return a;
  const m = staffMessages(a.user.locale);
  const t = m.listings.ai.translations;
  if (!okId(listingId)) return { error: m.listings.ai.act.notFound };
  const names = m.listings.guide.lang as Record<string, string>;
  const input: ListingTranslations = {};
  for (const l of GUEST_LOCALES) {
    if (l === "fr") continue;
    const title = str(form.get(`title_${l}`)).replace(/\s+/g, " ").trim();
    const description = str(form.get(`description_${l}`)).trim();
    if (title && (title.length < 3 || title.length > LISTING_TITLE_MAX)) return { error: fill(t.titleLength, { lang: names[l] ?? l }) };
    if (description.length > LISTING_DESCRIPTION_MAX) return { error: fill(t.descriptionLength, { lang: names[l] ?? l }) };
    input[l] = { title, description };
  }
  try {
    await saveListingTranslations(a, listingId, input);
    updateTag(TAGS.listings);
    refresh();
    return { message: t.saved, saved: (prev.saved ?? 0) + 1 };
  } catch (e) {
    return bad(e);
  }
}
