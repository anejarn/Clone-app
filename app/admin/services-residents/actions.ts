"use server";

import { refresh } from "next/cache";
import { RESIDENT_SERVICES_PATH } from "@/lib/admin/sections";
import type { ResidentServiceKind, ServicePaymentMethod } from "@/lib/generated/prisma/enums";
import { fill, staffMessages, type StaffMessages } from "@/lib/i18n/staff";
import { intField, str, type FormState } from "@/lib/quality/form-state";
import { parseChecklist, RESIDENT_KINDS } from "@/lib/resident/offers";
import { parseQuoteRows } from "@/lib/resident/quote";
import { parseSlots } from "@/lib/resident/slots";
import { madToCents } from "@/lib/syndic/params";
import { requireAdminAction, type Authorized } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { saveOffer, updateResidentSettings } from "@/lib/server/resident/catalog";
import { createPlanAsStaff, endPlanAsStaff, scheduleDueVisits } from "@/lib/server/resident/plans";
import { cancelAsStaff, completeAsStaff, recordPayment, scheduleRequest, sendQuote, setBilling, updateNotes } from "@/lib/server/resident/requests";
import { ID_RE } from "@/lib/server/schemas";

/**
 * Residents' services actions (V2-6, /admin/services-residents): associés only (requireAdminAction). Every id is
 * checked against the caller's organization in lib/server/resident (« introuvable » otherwise); every write is audited
 * there. Messages in the member's language.
 */

type T = StaffMessages["resident"];
const okId = (v: unknown): v is string => typeof v === "string" && ID_RE.test(v);
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** An AppError of the access check, as the form's error. */
function denied(e: unknown): { error: string } {
  if (e instanceof AppError) return { error: e.message };
  throw e;
}

async function run(guard: Authorized | { error: string }, prev: FormState, fn: (access: Authorized, t: T) => Promise<string | FormState>): Promise<FormState> {
  if ("error" in guard) return guard;
  const access = guard;
  const t = staffMessages(access.user.locale).resident;
  try {
    const r = await fn(access, t);
    refresh();
    if (typeof r === "string") return { message: r, saved: (prev.saved ?? 0) + 1 };
    return { ...r, saved: r.error ? prev.saved : (prev.saved ?? 0) + 1 };
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
}

async function photos(form: FormData): Promise<Uint8Array[]> {
  const files = form.getAll("photos").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f && (f as File).size > 0);
  return Promise.all(files.map(async (f) => new Uint8Array(await f.arrayBuffer())));
}

/** "09:30" → 570. */
function minutes(v: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const n = Number(m[1]) * 60 + Number(m[2]);
  return Number(m[1]) < 24 && Number(m[2]) < 60 ? n : null;
}

export async function sendQuoteAction(requestId: string, prev: FormState, form: FormData): Promise<FormState> {
  return run(await requireAdminAction(RESIDENT_SERVICES_PATH).catch(denied), prev, async (access, t) => {
    if (!okId(requestId)) return { error: t.detail.notFound };
    const rows = form.getAll("label").map((label, i) => ({ label, quantity: form.getAll("qty")[i], unit: form.getAll("unit")[i], cost: form.getAll("cost")[i] }));
    const parsed = parseQuoteRows(rows);
    if (!parsed.ok || parsed.lines.length === 0) return { error: t.errors.lines };
    const validUntil = str(form.get("validUntil")).trim();
    if (validUntil && !ISO.test(validUntil)) return { error: t.errors.day };
    await sendQuote(access, requestId, { lines: parsed.lines, validUntil: validUntil || null, note: str(form.get("note")) });
    return t.quote.sent;
  });
}

export async function scheduleAction(requestId: string, prev: FormState, form: FormData): Promise<FormState> {
  return run(await requireAdminAction(RESIDENT_SERVICES_PATH).catch(denied), prev, async (access, t) => {
    if (!okId(requestId)) return { error: t.detail.notFound };
    const day = str(form.get("day"));
    if (!ISO.test(day)) return { error: t.errors.day };
    const start = minutes(str(form.get("start")));
    const end = str(form.get("end")) === "24:00" ? 1440 : minutes(str(form.get("end")));
    if (start === null || end === null || end <= start) return { error: t.errors.time };
    const assignee = str(form.get("assigneeId"));
    const partner = str(form.get("partnerId"));
    await scheduleRequest(access, requestId, { day, start, end, assigneeId: okId(assignee) ? assignee : null, partnerId: okId(partner) ? partner : null });
    return t.schedule.done;
  });
}

export async function completeAction(requestId: string, prev: FormState, form: FormData): Promise<FormState> {
  return run(await requireAdminAction(RESIDENT_SERVICES_PATH).catch(denied), prev, async (access, t) => {
    if (!okId(requestId)) return { error: t.detail.notFound };
    await completeAsStaff(access, requestId, str(form.get("note")), await photos(form));
    return t.complete.done;
  });
}

export async function paymentAction(requestId: string, prev: FormState, form: FormData): Promise<FormState> {
  return run(await requireAdminAction(RESIDENT_SERVICES_PATH).catch(denied), prev, async (access, t) => {
    if (!okId(requestId)) return { error: t.detail.notFound };
    const method = str(form.get("method")) as ServicePaymentMethod;
    if (!["CASH", "CARD", "BANK_TRANSFER", "OTHER"].includes(method)) return { error: t.errors.method };
    await recordPayment(access, requestId, method);
    return t.payment.done;
  });
}

/** An owner's request: paid directly, or deducted from the owner's next statement (a rebilled expense). */
export async function billingAction(requestId: string, prev: FormState, form: FormData): Promise<FormState> {
  return run(await requireAdminAction(RESIDENT_SERVICES_PATH).catch(denied), prev, async (access, t) => {
    const billing = str(form.get("billing"));
    if (!okId(requestId) || (billing !== "DIRECT" && billing !== "OWNER_STATEMENT")) return { error: t.errors.method };
    await setBilling(access, requestId, billing);
    return t.billing.saved;
  });
}

export async function notesAction(requestId: string, prev: FormState, form: FormData): Promise<FormState> {
  return run(await requireAdminAction(RESIDENT_SERVICES_PATH).catch(denied), prev, async (access, t) => {
    if (!okId(requestId)) return { error: t.detail.notFound };
    await updateNotes(access, requestId, { internalNote: str(form.get("internalNote")), workNote: str(form.get("workNote")) });
    return t.notes.done;
  });
}

export async function cancelAction(requestId: string, prev: FormState, form: FormData): Promise<FormState> {
  return run(await requireAdminAction(RESIDENT_SERVICES_PATH).catch(denied), prev, async (access, t) => {
    if (!okId(requestId)) return { error: t.detail.notFound };
    await cancelAsStaff(access, requestId, str(form.get("reason")));
    return t.cancel.done;
  });
}

// ---------- Catalogue and settings ----------

export async function saveOfferAction(offerId: string | null, prev: FormState, form: FormData): Promise<FormState> {
  return run(await requireAdminAction(RESIDENT_SERVICES_PATH).catch(denied), prev, async (access, t) => {
    if (offerId !== null && !okId(offerId)) return { error: t.detail.notFound };
    const kind = str(form.get("kind")) as ResidentServiceKind;
    if (!(RESIDENT_KINDS as readonly string[]).includes(kind)) return { error: t.errors.number };
    const priceRaw = str(form.get("price")).trim();
    const priceCents = kind === "MAINTENANCE" || !priceRaw ? null : madToCents(priceRaw, { allowZero: true });
    if (kind !== "MAINTENANCE" && priceCents === null) return { error: t.errors.amount };
    const costRaw = str(form.get("cost")).trim();
    const costCents = costRaw ? madToCents(costRaw, { allowZero: true }) : 0;
    if (costCents === null) return { error: t.errors.amount };
    const duration = kind === "CLEANING" ? intField(form.get("duration"), 30, 720) : null;
    const visits = kind === "MONITORING" ? intField(form.get("visits"), 1, 8) : null;
    if ((kind === "CLEANING" && duration === null) || (kind === "MONITORING" && visits === null)) return { error: t.errors.number };
    const position = intField(form.get("position"), 0, 999, 0);
    if (position === null) return { error: t.errors.number };
    const label = { fr: str(form.get("labelFr")).trim(), ...Object.fromEntries((["ar", "en", "es"] as const).map((l) => [l, str(form.get(`label${l[0].toUpperCase()}${l[1]}`)).trim()]).filter(([, v]) => v)) };
    await saveOffer(access, offerId, {
      kind,
      label,
      description: { fr: str(form.get("description")).trim().slice(0, 1000) },
      priceCents,
      costCents,
      durationMinutes: duration,
      visitsPerMonth: visits,
      checklist: parseChecklist(str(form.get("checklist"))),
      active: form.get("active") === "on",
      position,
    });
    return t.catalogue.saved;
  });
}

export async function settingsAction(prev: FormState, form: FormData): Promise<FormState> {
  return run(await requireAdminAction(RESIDENT_SERVICES_PATH).catch(denied), prev, async (access, t) => {
    const lead = intField(form.get("lead"), 0, 720);
    const cancel = intField(form.get("cancel"), 0, 720);
    const validity = intField(form.get("validity"), 1, 90);
    if (lead === null || cancel === null || validity === null) return { error: t.errors.number };
    const slots = parseSlots(str(form.get("slots")));
    if (!slots) return { error: t.errors.slots };
    await updateResidentSettings(access, { leadHours: lead, cancelNoticeHours: cancel, quoteValidityDays: validity, slots });
    return t.settings.saved;
  });
}

// ---------- Monitoring plans ----------

export async function createPlanAction(prev: FormState, form: FormData): Promise<FormState> {
  return run(await requireAdminAction(RESIDENT_SERVICES_PATH).catch(denied), prev, async (access, t) => {
    const [ownerId, lotId] = str(form.get("apartment")).split(":");
    const offerId = str(form.get("offerId"));
    const startsOn = str(form.get("startsOn"));
    if (!okId(ownerId) || !okId(lotId) || !okId(offerId)) return { error: t.detail.notFound };
    if (!ISO.test(startsOn)) return { error: t.errors.day };
    await createPlanAsStaff(access, { coproOwnerId: ownerId, lotId, offerId, startsOn, notes: str(form.get("notes")) });
    return t.plans.created;
  });
}

export async function endPlanAction(planId: string, prev: FormState): Promise<FormState> {
  return run(await requireAdminAction(RESIDENT_SERVICES_PATH).catch(denied), prev, async (access, t) => {
    if (!okId(planId)) return { error: t.detail.notFound };
    await endPlanAsStaff(access, planId);
    return t.plans.endDone;
  });
}

export async function runVisitsAction(prev: FormState): Promise<FormState> {
  return run(await requireAdminAction(RESIDENT_SERVICES_PATH).catch(denied), prev, async (access, t) => fill(t.plans.ran, { n: await scheduleDueVisits(access.organizationId) }));
}
