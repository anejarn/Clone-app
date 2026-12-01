"use server";

import { refresh } from "next/cache";
import { coownerMessages, type CoownerMessages } from "@/lib/i18n/coowner";
import type { FormState } from "@/lib/quality/form-state";
import { requireCoownerAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { ID_RE } from "@/lib/server/schemas";
import { castVote } from "@/lib/server/syndic/assemblies";
import { coownerLocale } from "@/lib/server/syndic/context";
import { viewerOf } from "@/lib/server/syndic/coowner";
import { commentTicketAsCoowner, createTicketAsCoowner, TICKET_AREAS } from "@/lib/server/syndic/tickets";
import type { CoproTicketArea, CoproVoteChoice } from "@/lib/generated/prisma/enums";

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
