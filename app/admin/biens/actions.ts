"use server";

import { localizeFieldErrors } from "@/lib/i18n/staff/fields";
import { requestStaffLocale } from "@/lib/server/request-locale";

import { fill, staffMessages } from "@/lib/i18n/staff";
import { refresh, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { listingFormValues, parseListingForm, type FieldErrors } from "@/lib/admin/listing-form";
import { TAGS } from "@/lib/data/repo";
import {
  addListingPhoto,
  createAdminListing,
  deleteListingPhoto,
  moveListingPhoto,
  updateAdminListing,
  type PhotoMove,
} from "@/lib/server/admin/listings";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { ID_RE } from "@/lib/server/schemas";
import { MAX_PHOTO_BYTES } from "@/lib/storage/images";

/**
 * Biens (ADMIN only). Every action checks the session, the role and double authentification again
 * (requireAdminAction), and only touches the caller's organization: the ids it receives come from the browser
 * and are looked up within that organization (404 otherwise).
 */

export interface FormState {
  error?: string;
  fieldErrors?: FieldErrors;
  /** The submitted values, to refill the form after an error. */
  values?: Record<string, unknown>;
  saved?: boolean;
}

export interface ActionResult {
  error?: string;
}

/** The flash messages in the member's language (lib/i18n/staff `listings.act`). */
const texts = (access: { user: { locale?: Parameters<typeof staffMessages>[0] } }) => staffMessages(access.user.locale).listings.act;

/** Refusals and rule violations become a message for the form; anything else is a real error. */
function failure(e: unknown): { error: string } {
  if (e instanceof AppError) return { error: e.message };
  throw e;
}

/** The public catalogue (cached homepage rows) shows listings: refresh it after any change. */
function changed() {
  updateTag(TAGS.listings);
}

export async function createListingAction(_prev: FormState, form: FormData): Promise<FormState> {
  const access = await requireAdminAction("/admin/biens").catch(failure);
  if ("error" in access) return access;
  const { organizationId } = access;
  const values = listingFormValues(form);
  const parsed = parseListingForm(values);
  if (!parsed.ok) return { error: texts(access).fixFields, fieldErrors: localizeFieldErrors(parsed.fieldErrors, requestStaffLocale()), values };
  let id: string;
  try {
    ({ id } = await createAdminListing(organizationId, parsed.input));
  } catch (e) {
    return { ...failure(e), values };
  }
  changed();
  redirect(`/admin/biens/${id}?cree=1`);
}

export async function updateListingAction(listingId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const access = await requireAdminAction("/admin/biens").catch(failure);
  if ("error" in access) return access;
  const { organizationId } = access;
  if (typeof listingId !== "string" || !ID_RE.test(listingId)) return { error: texts(access).notFound };
  const values = listingFormValues(form);
  const parsed = parseListingForm(values);
  if (!parsed.ok) return { error: texts(access).fixFields, fieldErrors: localizeFieldErrors(parsed.fieldErrors, requestStaffLocale()), values };
  try {
    await updateAdminListing(organizationId, listingId, parsed.input, { actorId: access.user.id, reason: String(form.get("priceReason") ?? "").trim().slice(0, 500) });
  } catch (e) {
    return { ...failure(e), values };
  }
  changed();
  redirect(`/admin/biens/${listingId}?modifie=1`);
}

/** One photo per call (the form sends the selected files one after the other). */
export async function uploadPhotoAction(listingId: string, form: FormData): Promise<ActionResult> {
  const access = await requireAdminAction("/admin/biens").catch(failure);
  if ("error" in access) return access;
  const { organizationId } = access;
  if (typeof listingId !== "string" || !ID_RE.test(listingId)) return { error: texts(access).notFound };
  const file = form.get("photo");
  if (!(file instanceof File) || file.size === 0) return { error: texts(access).choosePhoto };
  if (file.size > MAX_PHOTO_BYTES) return { error: fill(texts(access).photoTooBig, { max: MAX_PHOTO_BYTES / 1024 / 1024 }) };
  try {
    await addListingPhoto(organizationId, listingId, new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    return failure(e);
  }
  changed();
  refresh();
  return {};
}

export async function deletePhotoAction(listingId: string, photoId: string): Promise<ActionResult> {
  const access = await requireAdminAction("/admin/biens").catch(failure);
  if ("error" in access) return access;
  const { organizationId } = access;
  if (![listingId, photoId].every((id) => typeof id === "string" && ID_RE.test(id))) return { error: texts(access).notFound };
  try {
    await deleteListingPhoto(organizationId, listingId, photoId);
  } catch (e) {
    return failure(e);
  }
  changed();
  refresh();
  return {};
}

const MOVES: readonly PhotoMove[] = ["cover", "up", "down"];

export async function movePhotoAction(listingId: string, photoId: string, move: PhotoMove): Promise<ActionResult> {
  const access = await requireAdminAction("/admin/biens").catch(failure);
  if ("error" in access) return access;
  const { organizationId } = access;
  if (![listingId, photoId].every((id) => typeof id === "string" && ID_RE.test(id))) return { error: texts(access).notFound };
  if (!MOVES.includes(move)) return { error: texts(access).unknownMove };
  try {
    await moveListingPhoto(organizationId, listingId, photoId, move);
  } catch (e) {
    return failure(e);
  }
  changed();
  refresh();
  return {};
}
