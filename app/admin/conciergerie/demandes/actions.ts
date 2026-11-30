"use server";

import { staffMessages } from "@/lib/i18n/staff";
import { refresh } from "next/cache";
import { CONCIERGE_REQUESTS_PATH } from "@/lib/admin/sections";
import { SEND_CHANNELS } from "@/lib/concierge/catalog";
import { parseFinalPriceForm, parseInternalNote, parsePaymentMethod, type FieldErrors } from "@/lib/concierge/form";
import { formValues } from "@/lib/guide/form";
import type { PartnerChannel } from "@/lib/generated/prisma/enums";
import { requireAdminAction } from "@/lib/server/authz";
import { cancelPayment, markSent, recordPayment, setFinalPrice, setGuestPhoneShared, setInternalNote, setPartnerPaid, setRequestStatus } from "@/lib/server/concierge/requests";
import { AppError } from "@/lib/server/errors";
import { ID_RE } from "@/lib/server/schemas";

/**
 * Guests' service requests (Conciergerie → Demandes), associés only: every action checks the session, the role and
 * double authentification again (requireAdminAction(CONCIERGE_REQUESTS_PATH)) and only touches the caller's
 * organization; another organization's request is « Demande introuvable. » (lib/server/concierge/requests.ts, which
 * also writes the audit trail).
 */

export interface RequestActionState {
  error?: string;
  fieldErrors?: FieldErrors;
  values?: Record<string, string>;
  message?: string;
}


const valid = (id: unknown): id is string => typeof id === "string" && ID_RE.test(id);
const MOVES = ["CONFIRMED", "DONE", "CANCELLED", "REFUSED"] as const;
type Move = (typeof MOVES)[number];

/** The flash messages in the member's language (lib/i18n/staff `concierge.act`). */
const texts = (a: { user: { locale?: Parameters<typeof staffMessages>[0] } }) => staffMessages(a.user.locale).concierge.act;

function failure(e: unknown): { error: string } {
  if (e instanceof AppError) return { error: e.message };
  throw e;
}

/** Records the request as sent to the partner by `via` (after the associé opened the WhatsApp / e-mail link), or assigns it in the partner's space (PORTAL, V2-2). */
export async function markSentAction(requestId: string, via: string): Promise<RequestActionState> {
  const a = await requireAdminAction(CONCIERGE_REQUESTS_PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (!valid(requestId)) return { error: t.requestNotFound };
  if (!(SEND_CHANNELS as readonly string[]).includes(via)) return { error: t.chooseChannel };
  let delivered: boolean;
  try {
    ({ delivered } = await markSent(a, requestId, via as PartnerChannel));
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: delivered ? t.sentToPartner : t.markedSent };
}

export async function setRequestStatusAction(requestId: string, to: string): Promise<RequestActionState> {
  const a = await requireAdminAction(CONCIERGE_REQUESTS_PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (!valid(requestId)) return { error: t.requestNotFound };
  if (!(MOVES as readonly string[]).includes(to)) return { error: t.unknownStatus };
  try {
    await setRequestStatus(a, requestId, to as Move);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.statusSaved };
}

export async function setFinalPriceAction(requestId: string, _prev: RequestActionState, form: FormData): Promise<RequestActionState> {
  const a = await requireAdminAction(CONCIERGE_REQUESTS_PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (!valid(requestId)) return { error: t.requestNotFound };
  const values = formValues(form);
  const parsed = parseFinalPriceForm(values);
  if (!parsed.ok) return { error: t.fixFields, fieldErrors: parsed.fieldErrors, values };
  try {
    await setFinalPrice(a, requestId, parsed.input);
  } catch (e) {
    return { ...failure(e), values };
  }
  refresh();
  return { message: t.finalPriceSaved };
}

export async function recordPaymentAction(requestId: string, _prev: RequestActionState, form: FormData): Promise<RequestActionState> {
  const a = await requireAdminAction(CONCIERGE_REQUESTS_PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (!valid(requestId)) return { error: t.requestNotFound };
  const method = parsePaymentMethod(String(form.get("method") ?? ""));
  if (!method) return { error: t.chooseMethod };
  try {
    await recordPayment(a, requestId, method);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.paymentSaved };
}

export async function cancelPaymentAction(requestId: string): Promise<RequestActionState> {
  const a = await requireAdminAction(CONCIERGE_REQUESTS_PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (!valid(requestId)) return { error: t.requestNotFound };
  try {
    await cancelPayment(a, requestId);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.paymentRemoved };
}

export async function setInternalNoteAction(requestId: string, _prev: RequestActionState, form: FormData): Promise<RequestActionState> {
  const a = await requireAdminAction(CONCIERGE_REQUESTS_PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (!valid(requestId)) return { error: t.requestNotFound };
  const parsed = parseInternalNote(String(form.get("internalNote") ?? ""));
  if (!parsed.ok) return { error: parsed.error };
  try {
    await setInternalNote(a, requestId, parsed.note);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.noteSaved };
}

/** V2-2: whether the partner's space shows the guest's phone for this request. */
export async function setGuestPhoneSharedAction(requestId: string, _prev: RequestActionState, form: FormData): Promise<RequestActionState> {
  const a = await requireAdminAction(CONCIERGE_REQUESTS_PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (!valid(requestId)) return { error: t.requestNotFound };
  try {
    await setGuestPhoneShared(a, requestId, form.get("shared") === "on");
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: staffMessages(a.user.locale).concierge.portal.saved };
}

/** V2-2: the partner's price of a request carried out marked paid to the partner, or taken back. */
export async function setPartnerPaidAction(requestId: string, paid: boolean): Promise<RequestActionState> {
  const a = await requireAdminAction(CONCIERGE_REQUESTS_PATH).catch(failure);
  if ("error" in a) return a;
  const t = texts(a);
  if (!valid(requestId)) return { error: t.requestNotFound };
  try {
    await setPartnerPaid(a, requestId, paid === true);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: staffMessages(a.user.locale).concierge.portal.saved };
}
