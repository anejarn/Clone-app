"use server";

import { fill, staffMessages } from "@/lib/i18n/staff";
import { refresh } from "next/cache";
import {
  formValues,
  parseAccessCode,
  parseConcierge,
  parseGuideTexts,
  parseRecommendation,
  parseWifi,
  GUIDE_LIMITS,
  type GuideFieldErrors,
} from "@/lib/guide/form";
import {
  addAccessCode,
  addGuidePhoto,
  addRecommendation,
  deleteAccessCode,
  deleteGuidePhoto,
  deleteRecommendation,
  revealListingSecrets,
  saveConcierge,
  saveGuideTexts,
  saveWifi,
  updateAccessCode,
  updateRecommendation,
  type RevealedSecrets,
} from "@/lib/server/guide/admin";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { ID_RE } from "@/lib/server/schemas";
import { MAX_PHOTO_BYTES } from "@/lib/storage/images";

/**
 * Welcome guide in the back-office (Biens → Guide d'accueil, and « Guide : réglages communs »), ADMIN only: every
 * action checks the session, the role and double authentification again (requireAdminAction("/admin/biens")) and
 * only touches the caller's organization. Rules, encryption and audit trail: lib/server/guide/admin.ts.
 */

export interface GuideFormState {
  error?: string;
  fieldErrors?: GuideFieldErrors;
  values?: Record<string, string>;
  message?: string;
}

export interface RevealState {
  error?: string;
  secrets?: RevealedSecrets;
}

const PATH = "/admin/biens";
const ok = (id: unknown) => typeof id === "string" && ID_RE.test(id);

function failure(e: unknown): { error: string } {
  if (e instanceof AppError) return { error: e.message };
  throw e;
}

/** The flash messages in the member's language (lib/i18n/staff `listings.guide.act`). */
const texts = (access: { user: { locale?: Parameters<typeof staffMessages>[0] } }) => staffMessages(access.user.locale).listings.guide.act;
type Texts = ReturnType<typeof texts>;

const invalid = (t: Texts, fieldErrors: GuideFieldErrors, values: Record<string, string>): GuideFormState => ({ error: t.fixFields, fieldErrors, values });

export async function saveGuideTextsAction(listingId: string, _prev: GuideFormState, form: FormData): Promise<GuideFormState> {
  const a = await requireAdminAction(PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (!ok(listingId)) return { error: t.notFound };
  const values = formValues(form);
  const parsed = parseGuideTexts(values);
  if (!parsed.ok) return invalid(t, parsed.fieldErrors, values);
  try {
    await saveGuideTexts(a, listingId, parsed.input);
  } catch (e) {
    return { ...failure(e), values };
  }
  refresh();
  return { message: t.guideSaved };
}

export async function saveWifiAction(listingId: string, _prev: GuideFormState, form: FormData): Promise<GuideFormState> {
  const a = await requireAdminAction(PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (!ok(listingId)) return { error: t.notFound };
  const values = formValues(form);
  const parsed = parseWifi(values);
  // The password is never sent back to the browser, even after an error.
  const { wifiPassword: _p, ...safe } = values;
  void _p;
  if (!parsed.ok) return invalid(t, parsed.fieldErrors, safe);
  try {
    await saveWifi(a, listingId, parsed.input);
  } catch (e) {
    return { ...failure(e), values: safe };
  }
  refresh();
  return { message: t.wifiSaved };
}

export async function addCodeAction(listingId: string, _prev: GuideFormState, form: FormData): Promise<GuideFormState> {
  const a = await requireAdminAction(PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (!ok(listingId)) return { error: t.notFound };
  const values = formValues(form);
  const parsed = parseAccessCode(values, { requireValue: true });
  const { value: _v, ...safe } = values;
  void _v;
  if (!parsed.ok) return invalid(t, parsed.fieldErrors, safe);
  try {
    await addAccessCode(a, listingId, parsed.input);
  } catch (e) {
    return { ...failure(e), values: safe };
  }
  refresh();
  return { message: t.codeAdded };
}

export async function updateCodeAction(listingId: string, codeId: string, _prev: GuideFormState, form: FormData): Promise<GuideFormState> {
  const a = await requireAdminAction(PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (!ok(listingId) || !ok(codeId)) return { error: t.codeNotFound };
  const values = formValues(form);
  const parsed = parseAccessCode(values, { requireValue: false });
  const { value: _v, ...safe } = values;
  void _v;
  if (!parsed.ok) return invalid(t, parsed.fieldErrors, safe);
  try {
    await updateAccessCode(a, listingId, codeId, parsed.input);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.codeChanged };
}

export async function deleteCodeAction(listingId: string, codeId: string): Promise<GuideFormState> {
  const a = await requireAdminAction(PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (!ok(listingId) || !ok(codeId)) return { error: t.codeNotFound };
  try {
    await deleteAccessCode(a, listingId, codeId);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.codeDeleted };
}

/** Shows the home's codes and Wi-Fi password in clear to the associé (audited). */
export async function revealSecretsAction(listingId: string): Promise<RevealState> {
  const a = await requireAdminAction(PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (!ok(listingId)) return { error: t.notFound };
  try {
    return { secrets: await revealListingSecrets(a, listingId) };
  } catch (e) {
    return failure(e);
  }
}

export async function uploadGuidePhotoAction(listingId: string, form: FormData): Promise<GuideFormState> {
  const a = await requireAdminAction(PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (!ok(listingId)) return { error: t.notFound };
  const file = form.get("photo");
  if (!(file instanceof File) || file.size === 0) return { error: t.choosePhoto };
  if (file.size > MAX_PHOTO_BYTES) return { error: fill(t.photoTooBig, { max: MAX_PHOTO_BYTES / 1024 / 1024 }) };
  const caption = String(form.get("caption") ?? "").trim().slice(0, GUIDE_LIMITS.photoCaption);
  try {
    await addGuidePhoto(a, listingId, new Uint8Array(await file.arrayBuffer()), caption);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.photoAdded };
}

export async function deleteGuidePhotoAction(listingId: string, photoId: string): Promise<GuideFormState> {
  const a = await requireAdminAction(PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (!ok(listingId) || !ok(photoId)) return { error: t.photoNotFound };
  try {
    await deleteGuidePhoto(a, listingId, photoId);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.photoDeleted };
}

/** listingId null: one of the organization's default recommendations. */
export async function addRecommendationAction(listingId: string | null, _prev: GuideFormState, form: FormData): Promise<GuideFormState> {
  const a = await requireAdminAction(PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (listingId !== null && !ok(listingId)) return { error: t.notFound };
  const values = formValues(form);
  const parsed = parseRecommendation(values);
  if (!parsed.ok) return invalid(t, parsed.fieldErrors, values);
  try {
    await addRecommendation(a, listingId, parsed.input);
  } catch (e) {
    return { ...failure(e), values };
  }
  refresh();
  return { message: t.recoAdded };
}

export async function updateRecommendationAction(id: string, _prev: GuideFormState, form: FormData): Promise<GuideFormState> {
  const a = await requireAdminAction(PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (!ok(id)) return { error: t.recoNotFound };
  const values = formValues(form);
  const parsed = parseRecommendation(values);
  if (!parsed.ok) return invalid(t, parsed.fieldErrors, values);
  try {
    await updateRecommendation(a, id, parsed.input);
  } catch (e) {
    return { ...failure(e), values };
  }
  refresh();
  return { message: t.recoChanged };
}

export async function deleteRecommendationAction(id: string): Promise<GuideFormState> {
  const a = await requireAdminAction(PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (!ok(id)) return { error: t.recoNotFound };
  try {
    await deleteRecommendation(a, id);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.recoDeleted };
}

export async function saveConciergeAction(_prev: GuideFormState, form: FormData): Promise<GuideFormState> {
  const a = await requireAdminAction(PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  const values = formValues(form);
  const parsed = parseConcierge(values);
  if (!parsed.ok) return invalid(t, parsed.fieldErrors, values);
  try {
    await saveConcierge(a, parsed.input);
  } catch (e) {
    return { ...failure(e), values };
  }
  refresh();
  return { message: t.conciergeSaved };
}
