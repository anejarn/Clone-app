"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { travelerErrorTexts, travelerFormValues, TRAVELER_ERROR_CODES, type TravelerErrorCode } from "@/lib/declarations/traveler-form";
import { DEFAULT_GUEST_LOCALE, matchLocale, type GuestLocale } from "@/lib/i18n/locales";
import { fill, messages } from "@/lib/i18n/messages";
import { addGuestDocument, deleteGuestDocument, deleteGuestFiche, saveGuestFiche, submitGuestCheckin, type GuestCheckinError, type GuestContext } from "@/lib/server/checkin/guest";
import { clientKey } from "@/lib/server/rate-limit";
import { MAX_PHOTO_BYTES } from "@/lib/storage/images";
import { ID_RE } from "@/lib/server/schemas";

/**
 * The guest's online check-in (Lot 9a), no account: the guide link's token is the key, and the server checks
 * everything again (lib/server/checkin/guest.ts: the link, the window, the fiche's owner, the rate and size limits).
 * Server actions only accept same-origin POSTs (Next.js compares Origin and Host), like the guide's service requests.
 * Messages come back in the guest's language; the token is never logged.
 */

export interface CheckinFormState {
  ok?: boolean;
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  values?: Record<string, string>;
  /** Bumped on success, to close or reset the form. */
  saved?: number;
}

export interface CheckinResult {
  error?: string;
  message?: string;
}

const localeOf = (v: unknown): GuestLocale => matchLocale(typeof v === "string" ? v : "") ?? DEFAULT_GUEST_LOCALE;
const okId = (id: unknown): id is string => typeof id === "string" && ID_RE.test(id);

async function context(locale: GuestLocale): Promise<GuestContext> {
  const h = await headers();
  return { locale, client: clientKey(h), userAgent: h.get("user-agent") };
}

function errorText(locale: GuestLocale, code: GuestCheckinError): string {
  return messages(locale).checkin.errors[code];
}

function fieldCatalog(locale: GuestLocale): Record<TravelerErrorCode, string> {
  const e = messages(locale).checkin.errors;
  return Object.fromEntries(TRAVELER_ERROR_CODES.map((c) => [c, e[c]])) as Record<TravelerErrorCode, string>;
}

function photo(form: FormData, field: string): File | null {
  const f = form.get(field);
  return f instanceof File && f.size > 0 ? f : null;
}

export async function saveFicheAction(token: string, ficheId: string | null, prev: CheckinFormState, form: FormData): Promise<CheckinFormState> {
  const locale = localeOf(form.get("lang"));
  const m = messages(locale).checkin;
  const values = travelerFormValues(form);
  if (ficheId !== null && !okId(ficheId)) return { error: m.errors.notFound, values };
  const file = ficheId === null ? photo(form, "document") : null;
  if (file && file.size > MAX_PHOTO_BYTES) return { error: m.errors.documentSize, fieldErrors: { document: m.errors.documentSize }, values };
  const bytes = file ? new Uint8Array(await file.arrayBuffer()) : null;
  const r = await saveGuestFiche(token, ficheId, values, bytes, await context(locale));
  if (!r.ok) {
    if (r.code === "form") return { error: m.errors.form, fieldErrors: travelerErrorTexts(r.errors, fieldCatalog(locale)), values };
    return { error: errorText(locale, r.code), values, ...(r.code === "documentType" || r.code === "documentSize" ? { fieldErrors: { document: errorText(locale, r.code) } } : {}) };
  }
  refresh();
  const saved = (prev.saved ?? 0) + 1;
  if (r.documentError) return { ok: true, error: `${m.travelers.saved} ${errorText(locale, r.documentError)}`, saved };
  return { ok: true, message: m.travelers.saved, saved };
}

export async function deleteFicheAction(token: string, ficheId: string, lang: string): Promise<CheckinResult> {
  const locale = localeOf(lang);
  if (!okId(ficheId)) return { error: errorText(locale, "notFound") };
  const r = await deleteGuestFiche(token, ficheId, await context(locale));
  if (!r.ok) return { error: errorText(locale, r.code) };
  refresh();
  return { message: messages(locale).checkin.travelers.deleted };
}

/** One photo per call (recto, verso…), shrunk on the phone, encrypted by the server before storage. */
export async function uploadDocumentAction(token: string, ficheId: string, form: FormData): Promise<CheckinResult> {
  const locale = localeOf(form.get("lang"));
  if (!okId(ficheId)) return { error: errorText(locale, "notFound") };
  const file = photo(form, "document");
  if (!file) return { error: errorText(locale, "documentMissing") };
  if (file.size > MAX_PHOTO_BYTES) return { error: errorText(locale, "documentSize") };
  const r = await addGuestDocument(token, ficheId, new Uint8Array(await file.arrayBuffer()), await context(locale));
  if (!r.ok) return { error: errorText(locale, r.code) };
  refresh();
  return { message: messages(locale).checkin.travelers.photoAdded };
}

export async function deleteDocumentAction(token: string, documentId: string, lang: string): Promise<CheckinResult> {
  const locale = localeOf(lang);
  if (!okId(documentId)) return { error: errorText(locale, "notFound") };
  const r = await deleteGuestDocument(token, documentId, await context(locale));
  if (!r.ok) return { error: errorText(locale, r.code) };
  refresh();
  return { message: messages(locale).checkin.travelers.photoDeleted };
}

export async function submitCheckinAction(token: string, _prev: CheckinFormState, form: FormData): Promise<CheckinFormState> {
  const locale = localeOf(form.get("lang"));
  const m = messages(locale).checkin;
  const values: Record<string, string> = {};
  for (const k of ["arrivalTime", "accept", "fullName"]) {
    const v = form.get(k);
    values[k] = typeof v === "string" ? v.slice(0, 200) : "";
  }
  const r = await submitGuestCheckin(token, values, await context(locale));
  if (r.ok) {
    refresh();
    return { ok: true, message: m.sent };
  }
  if (r.code !== "form") return { error: errorText(locale, r.code), values };
  const fieldErrors: Record<string, string> = {};
  for (const [k, code] of Object.entries(r.fields)) fieldErrors[k] = m.errors[code];
  const problems = r.problems.map((p) => fill(m.errors[p], { count: r.adultsExpected }));
  return { error: [m.errors.form, ...problems].join(" "), fieldErrors, values };
}
