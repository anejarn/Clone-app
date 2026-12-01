"use server";

import { refresh } from "next/cache";
import { cookies, headers } from "next/headers";
import { coownerMessages, fill, type CoownerMessages } from "@/lib/i18n/coowner";
import { negotiateOwnerLocale, OWNER_LOCALE_COOKIE, type OwnerLocale } from "@/lib/i18n/owner";
import type { FormState } from "@/lib/quality/form-state";
import { requireRoleAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { acceptQuoteAsOwner, cancelAsOwner, createRequestAsOwner, declineQuoteAsOwner } from "@/lib/server/resident/requests";
import { ID_RE } from "@/lib/server/schemas";

/**
 * Services for the owners of managed homes (V2 completion, /proprietaire/services): ask for a maintenance job, gas or a
 * cleaning at one of their homes, answer a devis, cancel. Each action checks again that the caller is an OWNER of an
 * organization (requireRoleAction) and only touches their own requests and homes (lib/server/resident: « introuvable »
 * otherwise). Messages in the owner's language, from the residents' services catalog (lib/i18n/coowner services: the
 * owner portal has the same four languages).
 */

const okId = (v: unknown): v is string => typeof v === "string" && ID_RE.test(v);

async function ownerLocale(): Promise<OwnerLocale> {
  const [jar, h] = await Promise.all([cookies(), headers()]);
  return negotiateOwnerLocale({ cookie: jar.get(OWNER_LOCALE_COOKIE)?.value, acceptLanguage: h.get("accept-language") });
}

function failure(e: unknown, t: CoownerMessages, leadHours = 24): FormState {
  if (!(e instanceof AppError)) throw e;
  const s = t.services.errors;
  const map: Record<string, string> = {
    UNAUTHENTICATED: t.errors.signIn,
    NOT_FOUND: t.errors.notFound,
    FORBIDDEN: t.errors.notFound,
    TWO_FACTOR_REQUIRED: t.errors.notFound,
    INVALID_FILE: t.errors.photo,
    TOO_MANY_PHOTOS: t.errors.photo,
    INVALID_LOT: s.lot,
    INVALID_OFFER: s.offer,
    INVALID_DAY: s.day,
    INVALID_SLOT: s.slot,
    TOO_SOON: fill(s.lead, { hours: leadHours }),
    INVALID_QUANTITY: s.quantity,
    QUOTE_EXPIRED: s.quoteExpired,
    TOO_LATE: s.cannotCancel,
    REQUEST_STATE: s.state,
  };
  if (map[e.code]) return { error: map[e.code] };
  if (e.code === "INVALID_FIELD" && /Objet/.test(e.message)) return { error: s.subject };
  if (e.code === "INVALID_FIELD" && /problème/.test(e.message)) return { error: s.description };
  return { error: t.errors.generic };
}

async function photos(form: FormData): Promise<Uint8Array[]> {
  const files = form.getAll("photos").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f && (f as File).size > 0);
  return Promise.all(files.map(async (f) => new Uint8Array(await f.arrayBuffer())));
}

export async function requestOwnerServiceAction(kind: "MAINTENANCE" | "GAS" | "CLEANING", prev: FormState, form: FormData): Promise<FormState> {
  const locale = await ownerLocale();
  const t = coownerMessages(locale);
  let lead = 24;
  try {
    const access = await requireRoleAction("OWNER");
    if (!["MAINTENANCE", "GAS", "CLEANING"].includes(kind)) return { error: t.errors.notFound };
    const listingId = String(form.get("listingId") ?? "");
    const offerId = String(form.get("offerId") ?? "");
    if (!okId(listingId)) return { error: t.services.errors.lot };
    if (!okId(offerId)) return { error: t.services.errors.offer };
    const slotRaw = String(form.get("slot") ?? "");
    const qtyRaw = String(form.get("quantity") ?? "1");
    lead = Number(form.get("lead") ?? 24) || 24;
    await createRequestAsOwner(
      access,
      { userId: access.user.id, organizationId: access.organizationId },
      listingId,
      {
        kind,
        offerId,
        subject: String(form.get("subject") ?? ""),
        description: String(form.get("description") ?? ""),
        quantity: /^\d{1,2}$/.test(qtyRaw) ? Number(qtyRaw) : NaN,
        day: String(form.get("day") ?? ""),
        slot: /^\d$/.test(slotRaw) ? Number(slotRaw) : NaN,
      },
      kind === "MAINTENANCE" ? await photos(form) : [],
      locale,
    );
  } catch (e) {
    return failure(e, t, lead);
  }
  refresh();
  return { message: kind === "MAINTENANCE" ? t.services.maintenance.created : kind === "GAS" ? t.services.gas.created : t.services.cleaning.created, saved: (prev.saved ?? 0) + 1 };
}

export async function answerOwnerQuoteAction(requestId: string, quoteId: string, accept: boolean, prev: FormState): Promise<FormState> {
  const t = coownerMessages(await ownerLocale());
  try {
    const access = await requireRoleAction("OWNER");
    if (!okId(requestId) || !okId(quoteId)) return { error: t.errors.notFound };
    await (accept ? acceptQuoteAsOwner : declineQuoteAsOwner)(access, { userId: access.user.id, organizationId: access.organizationId }, requestId, quoteId);
  } catch (e) {
    return failure(e, t);
  }
  refresh();
  return { message: accept ? t.services.detail.accepted : t.services.detail.declined, saved: (prev.saved ?? 0) + 1 };
}

export async function cancelOwnerServiceAction(requestId: string, prev: FormState): Promise<FormState> {
  const t = coownerMessages(await ownerLocale());
  try {
    const access = await requireRoleAction("OWNER");
    if (!okId(requestId)) return { error: t.errors.notFound };
    await cancelAsOwner(access, { userId: access.user.id, organizationId: access.organizationId }, requestId);
  } catch (e) {
    return failure(e, t);
  }
  refresh();
  return { message: t.services.detail.cancelled, saved: (prev.saved ?? 0) + 1 };
}
