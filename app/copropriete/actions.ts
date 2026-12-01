"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { siteOrigin } from "@/lib/server/guest-locale";
import { startResidentCheckout } from "@/lib/server/payments/checkout";
import { coownerMessages, fill, type CoownerMessages } from "@/lib/i18n/coowner";
import type { FormState } from "@/lib/quality/form-state";
import { requireCoownerAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { ID_RE } from "@/lib/server/schemas";
import { castVote, giveProxy, revokeProxy } from "@/lib/server/syndic/assemblies";
import { coownerLocale } from "@/lib/server/syndic/context";
import { viewerOf } from "@/lib/server/syndic/coowner";
import { commentTicketAsCoowner, createTicketAsCoowner, TICKET_AREAS } from "@/lib/server/syndic/tickets";
import type { CoproTicketArea, CoproVoteChoice } from "@/lib/generated/prisma/enums";
import { subscribePlan, endPlanAsResident } from "@/lib/server/resident/plans";
import { acceptQuote, cancelAsResident, createRequestAsResident, declineQuote } from "@/lib/server/resident/requests";

/**
 * The copropriétaires' portal actions (V2-5): report a ticket, comment one, vote. Each checks again that the caller is a
 * COOWNER of an organization (requireCoownerAction) and a copropriétaire of the copropriété named (lib/server/syndic:
 * « introuvable » otherwise). Messages are in the copropriétaire's language (lib/i18n/coowner).
 */

function failure(e: unknown, t: CoownerMessages): FormState {
  if (!(e instanceof AppError)) throw e;
  if (e.code === "UNAUTHENTICATED") return { error: t.errors.signIn };
  if (e.code === "NOT_FOUND" || e.code === "FORBIDDEN" || e.code === "TWO_FACTOR_REQUIRED") return { error: t.errors.notFound };
  if (e.code === "INVALID_FILE" || e.code === "TOO_MANY_PHOTOS") return { error: t.errors.photo };
  if (e.code === "VOTE_CLOSED") return { error: t.errors.voteClosed };
  if (e.code === "ALREADY_VOTED") return { error: t.errors.alreadyVoted };
  if (e.code === "PROXY_LIMIT") return { error: t.errors.proxyLimit };
  if (e.code === "PROXY_EXISTS") return { error: t.errors.proxyExists };
  if (e.code === "PROXY_GIVEN") return { error: t.errors.proxyGiven };
  if (e.code === "NO_TANTIEMES") return { error: t.errors.noWeight };
  if (e.code === "INVALID_FIELD") return { error: t.errors.generic };
  return { error: t.errors.generic };
}

const okId = (v: unknown): v is string => typeof v === "string" && ID_RE.test(v);

async function photos(form: FormData): Promise<Uint8Array[]> {
  const files = form.getAll("photos").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f && (f as File).size > 0);
  return Promise.all(files.map(async (f) => new Uint8Array(await f.arrayBuffer())));
}

export async function createTicketAction(coproprieteId: string, prev: FormState, form: FormData): Promise<FormState> {
  const t = coownerMessages(await coownerLocale());
  try {
    const access = await requireCoownerAction();
    if (!okId(coproprieteId)) return { error: t.errors.notFound };
    const title = String(form.get("title") ?? "").trim();
    if (title.length < 3 || title.length > 160) return { error: t.errors.title };
    const area = String(form.get("area") ?? "") as CoproTicketArea;
    if (!(TICKET_AREAS as readonly string[]).includes(area)) return { error: t.errors.generic };
    const building = String(form.get("buildingId") ?? "");
    await createTicketAsCoowner(access, viewerOf(access), coproprieteId, { area, title, description: String(form.get("description") ?? ""), buildingId: okId(building) ? building : null }, await photos(form));
  } catch (e) {
    return failure(e, t);
  }
  refresh();
  return { message: t.tickets.created, saved: (prev.saved ?? 0) + 1 };
}

export async function commentTicketAction(coproprieteId: string, ticketId: string, prev: FormState, form: FormData): Promise<FormState> {
  const t = coownerMessages(await coownerLocale());
  try {
    const access = await requireCoownerAction();
    if (!okId(coproprieteId) || !okId(ticketId)) return { error: t.errors.notFound };
    const body = String(form.get("comment") ?? "").trim();
    if (!body || body.length > 2000) return { error: t.errors.comment };
    await commentTicketAsCoowner(access, viewerOf(access), coproprieteId, ticketId, body);
  } catch (e) {
    return failure(e, t);
  }
  refresh();
  return { message: t.tickets.commented, saved: (prev.saved ?? 0) + 1 };
}

export async function voteAction(coproprieteId: string, resolutionId: string, lotId: string, prev: FormState, form: FormData): Promise<FormState> {
  const t = coownerMessages(await coownerLocale());
  try {
    const access = await requireCoownerAction();
    if (!okId(coproprieteId) || !okId(resolutionId) || !okId(lotId)) return { error: t.errors.notFound };
    const choice = String(form.get("choice") ?? "") as CoproVoteChoice;
    if (!["FOR", "AGAINST", "ABSTAIN"].includes(choice)) return { error: t.errors.choice };
    await castVote(access, viewerOf(access), coproprieteId, { resolutionId, lotId, choice });
  } catch (e) {
    return failure(e, t);
  }
  refresh();
  return { message: t.assemblies.voted, saved: (prev.saved ?? 0) + 1 };
}

/** Gives the proxy (pouvoir) of one of the copropriétaire's lots to another copropriétaire, for one assembly. */
export async function giveProxyAction(coproprieteId: string, assemblyId: string, lotId: string, prev: FormState, form: FormData): Promise<FormState> {
  const t = coownerMessages(await coownerLocale());
  try {
    const access = await requireCoownerAction();
    const holderId = String(form.get("holderId") ?? "");
    if (!okId(coproprieteId) || !okId(assemblyId) || !okId(lotId) || !okId(holderId)) return { error: t.errors.notFound };
    await giveProxy(access, viewerOf(access), coproprieteId, assemblyId, { lotId, holderId });
  } catch (e) {
    return failure(e, t);
  }
  refresh();
  return { message: t.assemblies.proxyGiven, saved: (prev.saved ?? 0) + 1 };
}

export async function revokeProxyAction(coproprieteId: string, assemblyId: string, proxyId: string, prev: FormState): Promise<FormState> {
  const t = coownerMessages(await coownerLocale());
  try {
    const access = await requireCoownerAction();
    if (!okId(coproprieteId) || !okId(assemblyId) || !okId(proxyId)) return { error: t.errors.notFound };
    await revokeProxy(access, viewerOf(access), coproprieteId, proxyId);
  } catch (e) {
    return failure(e, t);
  }
  refresh();
  return { message: t.assemblies.proxyRevoked, saved: (prev.saved ?? 0) + 1 };
}

// ---------- V2-6: services aux résidents ----------

/** The residents' services errors, in the resident's language (lib/i18n/coowner services.errors). */
function serviceFailure(e: unknown, t: CoownerMessages, leadHours = 24): FormState {
  if (!(e instanceof AppError)) throw e;
  const s = t.services.errors;
  const map: Record<string, string> = {
    INVALID_LOT: s.lot,
    INVALID_OFFER: s.offer,
    INVALID_DAY: s.day,
    INVALID_SLOT: s.slot,
    TOO_SOON: fill(s.lead, { hours: leadHours }),
    INVALID_QUANTITY: s.quantity,
    QUOTE_EXPIRED: s.quoteExpired,
    TOO_LATE: s.cannotCancel,
    ALREADY_PLAN: s.alreadyPlan,
    REQUEST_STATE: s.state,
  };
  if (map[e.code]) return { error: map[e.code] };
  if (e.code === "INVALID_FIELD" && /Objet/.test(e.message)) return { error: s.subject };
  if (e.code === "INVALID_FIELD" && /problème/.test(e.message)) return { error: s.description };
  return failure(e, t);
}

export async function requestServiceAction(coproprieteId: string, kind: "MAINTENANCE" | "GAS" | "CLEANING", prev: FormState, form: FormData): Promise<FormState> {
  const locale = await coownerLocale();
  const t = coownerMessages(locale);
  let lead = 24;
  try {
    const access = await requireCoownerAction();
    if (!okId(coproprieteId) || !["MAINTENANCE", "GAS", "CLEANING"].includes(kind)) return { error: t.errors.notFound };
    const lotId = String(form.get("lotId") ?? "");
    const offerId = String(form.get("offerId") ?? "");
    if (!okId(lotId)) return { error: t.services.errors.lot };
    if (!okId(offerId)) return { error: t.services.errors.offer };
    const slotRaw = String(form.get("slot") ?? "");
    const qtyRaw = String(form.get("quantity") ?? "1");
    lead = Number(form.get("lead") ?? 24) || 24;
    await createRequestAsResident(
      access,
      viewerOf(access),
      coproprieteId,
      {
        kind,
        lotId,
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
    return serviceFailure(e, t, lead);
  }
  refresh();
  return { message: kind === "MAINTENANCE" ? t.services.maintenance.created : kind === "GAS" ? t.services.gas.created : t.services.cleaning.created, saved: (prev.saved ?? 0) + 1 };
}

export async function answerQuoteAction(coproprieteId: string, requestId: string, quoteId: string, accept: boolean, prev: FormState): Promise<FormState> {
  const t = coownerMessages(await coownerLocale());
  try {
    const access = await requireCoownerAction();
    if (!okId(coproprieteId) || !okId(requestId) || !okId(quoteId)) return { error: t.errors.notFound };
    await (accept ? acceptQuote : declineQuote)(access, viewerOf(access), coproprieteId, requestId, quoteId);
  } catch (e) {
    return serviceFailure(e, t);
  }
  refresh();
  return { message: accept ? t.services.detail.accepted : t.services.detail.declined, saved: (prev.saved ?? 0) + 1 };
}

export async function cancelServiceAction(coproprieteId: string, requestId: string, prev: FormState): Promise<FormState> {
  const t = coownerMessages(await coownerLocale());
  try {
    const access = await requireCoownerAction();
    if (!okId(coproprieteId) || !okId(requestId)) return { error: t.errors.notFound };
    await cancelAsResident(access, viewerOf(access), coproprieteId, requestId);
  } catch (e) {
    return serviceFailure(e, t);
  }
  refresh();
  return { message: t.services.detail.cancelled, saved: (prev.saved ?? 0) + 1 };
}

export async function subscribePlanAction(coproprieteId: string, prev: FormState, form: FormData): Promise<FormState> {
  const t = coownerMessages(await coownerLocale());
  try {
    const access = await requireCoownerAction();
    const lotId = String(form.get("lotId") ?? "");
    const offerId = String(form.get("offerId") ?? "");
    if (!okId(coproprieteId)) return { error: t.errors.notFound };
    if (!okId(lotId)) return { error: t.services.errors.lot };
    if (!okId(offerId)) return { error: t.services.errors.offer };
    await subscribePlan(access, viewerOf(access), coproprieteId, { lotId, offerId, notes: String(form.get("notes") ?? "") });
  } catch (e) {
    return serviceFailure(e, t);
  }
  refresh();
  return { message: t.services.monitoring.subscribed, saved: (prev.saved ?? 0) + 1 };
}

export async function endPlanAction(coproprieteId: string, planId: string, prev: FormState): Promise<FormState> {
  const t = coownerMessages(await coownerLocale());
  try {
    const access = await requireCoownerAction();
    if (!okId(coproprieteId) || !okId(planId)) return { error: t.errors.notFound };
    await endPlanAsResident(access, viewerOf(access), coproprieteId, planId);
  } catch (e) {
    return serviceFailure(e, t);
  }
  refresh();
  return { message: t.services.monitoring.ended, saved: (prev.saved ?? 0) + 1 };
}

/**
 * V2-1: « Payer en ligne » on one of the resident's requests (devis accepted or catalogue price, unpaid): redirects to
 * the provider's page. The amount is the request's, read again by the server.
 */
export async function payResidentAction(coproprieteId: string, requestId: string): Promise<{ error: string }> {
  let url: string;
  try {
    const access = await requireCoownerAction();
    if (!okId(coproprieteId) || !okId(requestId)) return { error: "NOT_FOUND" };
    url = (await startResidentCheckout(access, coproprieteId, requestId, { baseUrl: await siteOrigin() })).redirectUrl;
  } catch (e) {
    if (e instanceof AppError) return { error: e.code };
    throw e;
  }
  redirect(url);
}
