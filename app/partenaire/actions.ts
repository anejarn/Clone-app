"use server";

import { refresh } from "next/cache";
import { cookies, headers } from "next/headers";
import { negotiatePartnerLocale, PARTNER_LOCALE_COOKIE, partnerMessages, type PartnerMessages } from "@/lib/i18n/partner";
import { requirePartnerAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { acceptRequest, completeRequest, refuseRequest } from "@/lib/server/partner/portal";
import { completeJob } from "@/lib/server/resident/partner";
import { ID_RE } from "@/lib/server/schemas";

/**
 * The partner portal's actions (V2-2): accept, refuse (with a reason), confirm a service carried out. Each checks again
 * that the caller is a PARTNER of an organization with its partner (requirePartnerAction) and only touches that
 * partner's requests of that organization (lib/server/partner/portal.ts: « introuvable » otherwise). Messages are in
 * the partner's language (lib/i18n/partner).
 */

export interface PartnerActionState {
  error?: string;
  message?: string;
}

async function texts(): Promise<PartnerMessages> {
  const [jar, h] = await Promise.all([cookies(), headers()]);
  return partnerMessages(negotiatePartnerLocale({ cookie: jar.get(PARTNER_LOCALE_COOKIE)?.value, acceptLanguage: h.get("accept-language") }));
}

function failure(e: unknown, t: PartnerMessages): PartnerActionState {
  if (!(e instanceof AppError)) throw e;
  if (e.code === "UNAUTHENTICATED") return { error: t.errors.signIn };
  if (e.code === "NOT_FOUND" || e.code === "FORBIDDEN" || e.code === "TWO_FACTOR_REQUIRED") return { error: t.errors.notFound };
  if (e.code === "REASON") return { error: t.errors.reason };
  if (e.code === "NO_PRICE") return { error: t.errors.noPrice };
  if (e.code === "REQUEST_STATUS") return { error: t.errors.status };
  return { error: t.errors.generic };
}

async function run(id: unknown, fn: (viewer: Awaited<ReturnType<typeof requirePartnerAction>>["viewer"], id: string) => Promise<void>, done: (t: PartnerMessages) => string): Promise<PartnerActionState> {
  const t = await texts();
  try {
    const { viewer } = await requirePartnerAction();
    if (typeof id !== "string" || !ID_RE.test(id)) return { error: t.errors.notFound };
    await fn(viewer, id);
  } catch (e) {
    return failure(e, t);
  }
  refresh();
  return { message: done(t) };
}

export async function acceptRequestAction(id: string): Promise<PartnerActionState> {
  return run(id, acceptRequest, (t) => t.request.accepted);
}

export async function refuseRequestAction(id: string, _prev: PartnerActionState, form: FormData): Promise<PartnerActionState> {
  const reason = String(form.get("reason") ?? "");
  return run(id, (v, rid) => refuseRequest(v, rid, reason), (t) => t.request.refused);
}

export async function completeRequestAction(id: string): Promise<PartnerActionState> {
  return run(id, completeRequest, (t) => t.request.completed);
}

/**
 * V2-6: the partner confirms a job at a resident's done, with photos and remarks (lib/server/resident/partner.ts: only
 * a job given to this partner, still to do).
 */
export async function completeJobAction(id: string, prev: { saved?: number }, form: FormData): Promise<PartnerActionState & { saved?: number }> {
  const t = await texts();
  try {
    const { viewer } = await requirePartnerAction();
    if (typeof id !== "string" || !ID_RE.test(id)) return { error: t.errors.notFound };
    const files = form.getAll("photos").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f && (f as File).size > 0);
    const photos = await Promise.all(files.map(async (f) => new Uint8Array(await f.arrayBuffer())));
    await completeJob(viewer, id, String(form.get("note") ?? ""), photos);
  } catch (e) {
    if (e instanceof AppError && (e.code === "PHOTO_REQUIRED" || e.code === "INVALID_FILE" || e.code === "TOO_MANY_PHOTOS")) return { error: t.jobs.photoError };
    return failure(e, t);
  }
  refresh();
  return { message: t.jobs.done, saved: (prev.saved ?? 0) + 1 };
}
