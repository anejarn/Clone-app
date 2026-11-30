"use server";

import { fill, plural, staffMessages } from "@/lib/i18n/staff";
import { refresh } from "next/cache";
import { DECLARATIONS_PATH, MY_TASKS_PATH } from "@/lib/admin/sections";
import { travelerFormValues, type TravelerFieldErrors } from "@/lib/declarations/traveler-form";
import { requireAdminAction } from "@/lib/server/authz";
import { addTravelerDocument, deleteTraveler, deleteTravelerDocument, MAX_DOCUMENT_BYTES, saveTraveler, setDeclared, type CaptureScope } from "@/lib/server/declarations/travelers";
import { computeTaxNow, setTaxClosed } from "@/lib/server/declarations/tax";
import { validateCheckin } from "@/lib/server/checkin/team";
import { AppError } from "@/lib/server/errors";
import { ID_RE } from "@/lib/server/schemas";

/**
 * Travellers' fiches (Lot 5). Every action checks the session, the role and double authentification again: from
 * Déclarations (scope { bookingId }) with the roles of /admin/declarations (associés); from a welcome task (scope
 * { taskId }) with those of /admin/mes-taches, then the task rule (lib/declarations/access.ts: an agent only for the
 * check-in assigned to them today or tomorrow). Rules, encryption and audit: lib/server/declarations/travelers.ts.
 */

export interface TravelerFormState {
  error?: string;
  message?: string;
  fieldErrors?: TravelerFieldErrors;
  values?: Record<string, string>;
  /** Bumped on success, to reset the form. */
  saved?: number;
}

export interface SimpleResult {
  error?: string;
  message?: string;
}

const ok = (id: unknown): id is string => typeof id === "string" && ID_RE.test(id);

function failure(e: unknown): { error: string } {
  if (e instanceof AppError) return { error: e.message };
  throw e;
}

/** The scope as sent by the page, checked; and the section whose roles open it. */
function readScope(scope: unknown): { scope: CaptureScope; section: typeof DECLARATIONS_PATH } | null {
  if (typeof scope !== "object" || scope === null) return null;
  const s = scope as Record<string, unknown>;
  if (ok(s.taskId) && s.bookingId === undefined) return { scope: { taskId: s.taskId }, section: MY_TASKS_PATH };
  if (ok(s.bookingId) && s.taskId === undefined) return { scope: { bookingId: s.bookingId }, section: DECLARATIONS_PATH };
  return null;
}

/** The flash messages in the member's language (lib/i18n/staff `declarations.act`). */
const texts = (access: { user: { locale?: Parameters<typeof staffMessages>[0] } }) => staffMessages(access.user.locale).declarations.act;
type Texts = ReturnType<typeof texts>;

async function documentBytes(form: FormData, field: string, t: Texts): Promise<Uint8Array | null | { error: string }> {
  const file = form.get(field);
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > MAX_DOCUMENT_BYTES) return { error: fill(t.fileTooBig, { max: MAX_DOCUMENT_BYTES / 1024 / 1024 }) };
  return new Uint8Array(await file.arrayBuffer());
}

export async function saveTravelerAction(rawScope: unknown, travelerId: string | null, prev: TravelerFormState, form: FormData): Promise<TravelerFormState> {
  const s = readScope(rawScope);
  const access = await requireAdminAction(s?.section ?? DECLARATIONS_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!s || (travelerId !== null && !ok(travelerId))) return { error: t.notFound };
  const values = travelerFormValues(form);
  const doc = travelerId === null ? await documentBytes(form, "document", t) : null;
  if (doc && "error" in doc) return { ...doc, values };
  try {
    const r = await saveTraveler(access, s.scope, travelerId, values, doc);
    if (!r.ok) return { error: t.fixFields, fieldErrors: r.fieldErrors, values };
    refresh();
    if (r.documentError) return { error: `Fiche enregistrée, mais la photo n'a pas été ajoutée : ${r.documentError}`, saved: (prev.saved ?? 0) + 1 };
    return { message: travelerId ? t.ficheChanged : t.travelerSaved, saved: (prev.saved ?? 0) + 1 };
  } catch (e) {
    return { ...failure(e), values };
  }
}

export async function deleteTravelerAction(rawScope: unknown, travelerId: string): Promise<SimpleResult> {
  const s = readScope(rawScope);
  const access = await requireAdminAction(s?.section ?? DECLARATIONS_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!s || !ok(travelerId)) return { error: t.notFound };
  try {
    await deleteTraveler(access, s.scope, travelerId);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.ficheDeleted };
}

/** One photo or scan per call (recto, verso…), encrypted before storage. */
export async function uploadTravelerDocumentAction(rawScope: unknown, travelerId: string, form: FormData): Promise<SimpleResult> {
  const s = readScope(rawScope);
  const access = await requireAdminAction(s?.section ?? DECLARATIONS_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!s || !ok(travelerId)) return { error: t.notFound };
  const doc = await documentBytes(form, "document", t);
  if (!doc) return { error: t.choosePhoto };
  if ("error" in doc) return doc;
  try {
    await addTravelerDocument(access, s.scope, travelerId, doc);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.photoAdded };
}

export async function deleteTravelerDocumentAction(rawScope: unknown, documentId: string): Promise<SimpleResult> {
  const s = readScope(rawScope);
  const access = await requireAdminAction(s?.section ?? DECLARATIONS_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!s || !ok(documentId)) return { error: t.notFound };
  try {
    await deleteTravelerDocument(access, s.scope, documentId);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.photoDeleted };
}

/** « Marquer comme déclaré » (télé-déclaration faite) or take it back, for every traveller of a stay. */
export async function setDeclaredAction(bookingId: string, declared: boolean): Promise<SimpleResult> {
  const access = await requireAdminAction(DECLARATIONS_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(bookingId)) return { error: t.notFound };
  try {
    const n = await setDeclared(access, bookingId, declared === true);
    refresh();
    return { message: declared ? plural(t.declared, n, access.user.locale) : t.undeclared };
  } catch (e) {
    return failure(e);
  }
}

export async function computeTaxAction(bookingId: string): Promise<SimpleResult> {
  const access = await requireAdminAction(DECLARATIONS_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(bookingId)) return { error: t.notFound };
  try {
    await computeTaxNow(access, bookingId);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.taxComputed };
}

export async function setTaxClosedAction(bookingId: string, closed: boolean): Promise<SimpleResult> {
  const access = await requireAdminAction(DECLARATIONS_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(bookingId)) return { error: t.notFound };
  try {
    await setTaxClosed(access, bookingId, closed === true);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: closed ? t.taxClosed : t.taxReopened };
}

/**
 * Lot 9a: « Valider l'enregistrement en ligne » — the fiches the guest sent are checked (and corrected if needed):
 * they become declarable and the guest can no longer change them. From Déclarations (associés) or from the welcome
 * task (its agent, today or tomorrow), like the fiches.
 */
export async function validateCheckinAction(rawScope: unknown): Promise<SimpleResult> {
  const s = readScope(rawScope);
  const access = await requireAdminAction(s?.section ?? DECLARATIONS_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!s) return { error: t.notFound };
  try {
    const r = await validateCheckin(access, s.scope);
    refresh();
    return { message: plural(t.validated, r.verified, access.user.locale) };
  } catch (e) {
    return failure(e);
  }
}
