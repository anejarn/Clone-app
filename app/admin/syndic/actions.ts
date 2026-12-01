"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { SYNDIC_PATH, SYNDIC_TICKETS_PATH } from "@/lib/admin/sections";
import type { CoproAssemblyKind, CoproExpenseCategory, CoproLotType, CoproMajority, CoproPaymentMethod, CoproTicketArea, CoproTicketStatus, CoproVoteChoice } from "@/lib/generated/prisma/enums";
import { isDocLocale } from "@/lib/i18n/documents";
import { fill, staffMad, staffMessages, type StaffMessages } from "@/lib/i18n/staff";
import { intField, str, type FormState } from "@/lib/quality/form-state";
import { CALLS_PER_YEAR, madToCents, parseDelays, percentToBps } from "@/lib/syndic/params";
import { requireAdminAction, type Authorized } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { ID_RE } from "@/lib/server/schemas";
import { addBudgetLine, addInvoice, adoptBudget, cancelPayment, closeYear, createBudget, deleteBudgetLine, deleteInvoice, issueExceptionalCall, issueProvisionalCall, markInvoicePaid, recordPayment, sendDueReminders, setBudgetWorksFund } from "@/lib/server/syndic/accounts";
import { addAssemblyDocument, addResolution, cancelAssembly, castProxyVoteAsStaff, closeAssembly, conveneAssembly, createAssembly, deleteResolution, giveProxyAsStaff, revokeProxyAsStaff, setAssemblyQuorum } from "@/lib/server/syndic/assemblies";
import { addBuilding, createCopropriete, deleteLot, giveCoownerAccess, recordSale, saveKey, saveLot, saveOwner, setCouncil, setOwnership, setTantiemes, updateCoproInfo, updateSettings } from "@/lib/server/syndic/setup";
import { createTicketAsStaff, updateTicket } from "@/lib/server/syndic/tickets";

/**
 * The syndic's actions (V2-5, Syndic section): associés only (requireAdminAction(SYNDIC_PATH)), except the
 * common-area tickets (SYNDIC_TICKETS_PATH: associés, and the agent a ticket is assigned to — checked again in
 * lib/server/syndic/tickets.ts). Every id is checked against the caller's organization in lib/server/syndic
 * (« introuvable » otherwise); every write is audited there. Messages in the member's language.
 */

type T = StaffMessages["syndic"];

const okId = (v: unknown): v is string => typeof v === "string" && ID_RE.test(v);

/** An AppError of the access check, as the form's error. */
function denied(e: unknown): { error: string } {
  if (e instanceof AppError) return { error: e.message };
  throw e;
}

async function run(access: Authorized, prev: FormState, fn: (access: Authorized, t: T) => Promise<string | FormState>): Promise<FormState> {
  const t = staffMessages(access.user.locale).syndic;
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

function fileBytes(form: FormData, name: string): Promise<Uint8Array | null> {
  const f = form.get(name);
  if (!f || typeof f === "string" || f.size === 0) return Promise.resolve(null);
  return f.arrayBuffer().then((b) => new Uint8Array(b));
}

/** A datetime-local value ("2027-01-15T18:30") typed in Marrakech time → the instant (Africa/Casablanca's offset then). */
function localDateTime(v: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const guess = new Date(`${v}:00Z`);
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Casablanca", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(guess).map((p) => [p.type, p.value]));
  const asLocal = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`);
  const d = new Date(guess.getTime() - (asLocal - guess.getTime()));
  return Number.isNaN(d.getTime()) ? null : d;
}

// ---------- Copropriétés ----------

export async function createCoproAction(prev: FormState, form: FormData): Promise<FormState> {
  let id: string | null = null;
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  const r = await run(guard, prev, async (access, t) => {
    const total = intField(form.get("generalTotal"), 1, 10_000_000);
    if (total === null) return { error: t.act.invalid };
    id = (await createCopropriete(access, { name: str(form.get("name")), address: str(form.get("address")), city: str(form.get("city")), generalTotal: total })).id;
    return t.create.created;
  });
  if (id && !r.error) redirect(`/admin/syndic/${id}/lots`);
  return r;
}

export async function updateInfoAction(coproId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    await updateCoproInfo(access, coproId, { name: str(form.get("name")), address: str(form.get("address")), city: str(form.get("city")) });
    return t.act.saved;
  });
}

export async function updateSettingsAction(coproId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const callsPerYear = intField(form.get("callsPerYear"), 1, 12);
    const bps = (n: string, min = 0) => percentToBps(str(form.get(n)), min);
    const values = {
      worksFundBps: bps("worksFund"),
      quorumBps: bps("quorum"),
      absoluteThresholdBps: bps("absolute", 0.01),
      qualifiedThresholdBps: bps("qualified", 0.01),
      doubleThresholdBps: bps("double", 0.01),
      doubleHeadcountBps: bps("doubleHeadcount", 0.01),
    };
    if (Object.values(values).some((v) => v === null)) return { error: t.act.percent };
    const delays = parseDelays(str(form.get("delays")));
    if (!delays) return { error: t.act.delays };
    const paymentDueDays = intField(form.get("dueDays"), 0, 365);
    const noticeDays = intField(form.get("notice"), 0, 365);
    const maxProxiesPerHolder = intField(form.get("maxProxies"), 1, 1000);
    if (callsPerYear === null || !(CALLS_PER_YEAR as readonly number[]).includes(callsPerYear) || paymentDueDays === null || noticeDays === null || maxProxiesPerHolder === null) return { error: t.act.invalid };
    await updateSettings(access, coproId, {
      callsPerYear,
      maxProxiesPerHolder,
      paymentDueDays,
      noticeDays,
      reminderDelaysDays: delays,
      autoReminders: form.get("autoReminders") === "on",
      debtorNamesToCouncil: form.get("debtorCouncil") === "on",
      debtorNamesToAll: form.get("debtorAll") === "on",
      ...(values as Record<keyof typeof values, number>),
    });
    return t.settings.saved;
  });
}

// ---------- Structure ----------

export async function addBuildingAction(coproId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    await addBuilding(access, coproId, str(form.get("name")));
    return t.act.saved;
  });
}

export async function saveLotAction(coproId: string, lotId: string | null, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const floorRaw = str(form.get("floor")).trim();
    const floor = floorRaw ? intField(floorRaw, -10, 200) : null;
    const surfaceRaw = str(form.get("surface")).trim().replace(",", ".");
    const surface = surfaceRaw ? Number(surfaceRaw) : null;
    if ((floorRaw && floor === null) || (surface !== null && !(surface > 0))) return { error: t.act.invalid };
    const building = str(form.get("buildingId"));
    await saveLot(access, coproId, { id: lotId, number: str(form.get("number")), type: str(form.get("type")) as CoproLotType, floor, surfaceM2: surface, buildingId: okId(building) ? building : null });
    return t.act.saved;
  });
}

export async function deleteLotAction(coproId: string, lotId: string, prev: FormState): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    await deleteLot(access, coproId, lotId);
    return t.act.deleted;
  });
}

export async function saveKeyAction(coproId: string, keyId: string | null, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const total = intField(form.get("total"), 1, 10_000_000);
    if (total === null) return { error: t.act.invalid };
    const building = str(form.get("buildingId"));
    await saveKey(access, coproId, { id: keyId, name: str(form.get("name")), totalTantiemes: total, buildingId: okId(building) ? building : null });
    return t.act.saved;
  });
}

export async function setTantiemesAction(coproId: string, keyId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const values = new Map<string, number>();
    for (const [k, v] of form.entries()) {
      if (!k.startsWith("lot_")) continue;
      const lotId = k.slice(4);
      const s = String(v).trim();
      if (!s) continue;
      const n = intField(s, 0, 10_000_000);
      if (n === null || !okId(lotId)) return { error: t.act.invalid };
      values.set(lotId, n);
    }
    const c = await setTantiemes(access, coproId, keyId, values);
    return c.ok ? fill(t.lots.keyOk, { sum: c.sum, total: c.total }) : fill(t.lots.keyBad, { sum: c.sum, total: c.total, diff: c.diff > 0 ? `+${c.diff}` : c.diff });
  });
}

export async function saveOwnerAction(coproId: string, ownerId: string | null, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const locale = str(form.get("locale"));
    await saveOwner(access, coproId, { id: ownerId, name: str(form.get("name")), email: str(form.get("email")), phone: str(form.get("phone")), locale: isDocLocale(locale) ? locale : null });
    return t.act.saved;
  });
}

export async function setCouncilAction(coproId: string, ownerId: string, council: boolean, prev: FormState): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    await setCouncil(access, coproId, ownerId, council);
    return t.act.saved;
  });
}

/** Up to three owners and their shares (« 100 » when left empty) from an ownership form, or null when invalid. */
function ownersOf(form: FormData): { ownerId: string; shareBps: number }[] | null {
  const owners: { ownerId: string; shareBps: number }[] = [];
  for (const i of [0, 1, 2]) {
    const ownerId = str(form.get(`owner_${i}`));
    if (!ownerId) continue;
    const share = percentToBps(str(form.get(`share_${i}`)) || "100", 0.01);
    if (!okId(ownerId) || share === null) return null;
    owners.push({ ownerId, shareBps: share });
  }
  return owners.length ? owners : null;
}

export async function setOwnershipAction(coproId: string, lotId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const owners = ownersOf(form);
    if (!owners) return { error: t.act.shares };
    await setOwnership(access, coproId, lotId, owners);
    return t.act.saved;
  });
}

/** A sale of the lot on a date: the previous owners go to the history, the buyers own it from that day. */
export async function recordSaleAction(coproId: string, lotId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const owners = ownersOf(form);
    if (!owners) return { error: t.act.shares };
    const date = str(form.get("date"));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: t.act.date };
    await recordSale(access, coproId, lotId, { date, owners });
    return t.lots.sold;
  });
}

export interface AccessState extends FormState {
  link?: string;
  whatsapp?: string;
}

export async function giveAccessAction(coproId: string, ownerId: string, prev: AccessState): Promise<AccessState> {
  let extra: Pick<AccessState, "link" | "whatsapp"> = {};
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  const r = await run(guard, prev, async (access, t) => {
    const res = await giveCoownerAccess(access, coproId, ownerId);
    if ("linked" in res) return t.owners.linked;
    extra = { link: res.issued.link, whatsapp: res.issued.whatsapp };
    return `${fill(t.owners.issued, { email: res.issued.email, expires: res.issued.expires })}${res.issued.delivered ? "" : ` ${t.owners.notDelivered}`}`;
  });
  return { ...r, ...extra };
}

// ---------- Budget and calls ----------

export async function createBudgetAction(coproId: string, prev: FormState, form: FormData): Promise<FormState> {
  let year: number | null = null;
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  const r = await run(guard, prev, async (access, t) => {
    year = intField(form.get("year"), 2000, 2200);
    if (year === null) return { error: t.act.invalid };
    await createBudget(access, coproId, year, form.get("copy") === "on");
    return t.budget.created;
  });
  if (year && !r.error) redirect(`/admin/syndic/${coproId}/budget?annee=${year}`);
  return r;
}

export async function addBudgetLineAction(coproId: string, budgetId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const amount = madToCents(str(form.get("amount")), { allowZero: true });
    if (amount === null) return { error: t.act.amount };
    const keyId = str(form.get("keyId"));
    if (!okId(keyId)) return { error: t.act.invalid };
    await addBudgetLine(access, coproId, budgetId, { category: str(form.get("category")) as CoproExpenseCategory, label: str(form.get("label")), keyId, amountCents: amount });
    return t.act.saved;
  });
}

export async function deleteBudgetLineAction(coproId: string, budgetId: string, lineId: string, prev: FormState): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    await deleteBudgetLine(access, coproId, budgetId, lineId);
    return t.act.deleted;
  });
}

export async function setWorksFundAction(coproId: string, budgetId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const bps = percentToBps(str(form.get("rate")));
    if (bps === null) return { error: t.act.percent };
    await setBudgetWorksFund(access, coproId, budgetId, bps);
    return t.act.saved;
  });
}

export async function adoptBudgetAction(coproId: string, budgetId: string, prev: FormState): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    await adoptBudget(access, coproId, budgetId);
    return t.budget.adopted;
  });
}

export async function issueCallAction(coproId: string, budgetId: string, index: number, prev: FormState): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    await issueProvisionalCall(access, coproId, budgetId, index);
    return t.budget.issued;
  });
}

export async function closeYearAction(coproId: string, budgetId: string, prev: FormState): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const r = await closeYear(access, coproId, budgetId);
    return fill(t.budget.closed, { amount: staffMad(r.totalCents, access.user.locale ?? "fr") });
  });
}

export async function exceptionalCallAction(coproId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const amount = madToCents(str(form.get("amount")));
    if (amount === null) return { error: t.act.amount };
    const keyId = str(form.get("keyId"));
    if (!okId(keyId)) return { error: t.act.invalid };
    await issueExceptionalCall(access, coproId, { label: str(form.get("label")), keyId, amountCents: amount, issueDate: str(form.get("issueDate")) || null });
    return t.calls.issued;
  });
}

// ---------- Payments, reminders ----------

export async function recordPaymentAction(coproId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const amount = madToCents(str(form.get("amount")));
    if (amount === null) return { error: t.act.amount };
    const ownerId = str(form.get("ownerId"));
    if (!okId(ownerId)) return { error: t.act.invalid };
    await recordPayment(access, coproId, { ownerId, amountCents: amount, method: str(form.get("method")) as CoproPaymentMethod, receivedOn: str(form.get("receivedOn")), reference: str(form.get("reference")), note: str(form.get("note")) });
    return t.payments.recorded;
  });
}

export async function cancelPaymentAction(coproId: string, paymentId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    await cancelPayment(access, coproId, paymentId, str(form.get("reason")));
    return t.payments.cancelled;
  });
}

export async function sendRemindersAction(coproId: string, prev: FormState): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const r = await sendDueReminders(access, access.organizationId, coproId);
    return r.sent === 0 ? t.payments.remindersNone : fill(t.payments.remindersSent, { sent: r.sent, delivered: r.delivered });
  });
}

// ---------- Invoices ----------

export async function addInvoiceAction(coproId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const amount = madToCents(str(form.get("amount")));
    if (amount === null) return { error: t.act.amount };
    const line = str(form.get("budgetLineId"));
    await addInvoice(access, coproId, { supplier: str(form.get("supplier")), number: str(form.get("number")), invoiceDate: str(form.get("date")), amountCents: amount, category: str(form.get("category")) as CoproExpenseCategory, budgetLineId: okId(line) ? line : null, description: str(form.get("description")) }, await fileBytes(form, "file"));
    return t.invoices.added;
  });
}

export async function markInvoicePaidAction(coproId: string, invoiceId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    await markInvoicePaid(access, coproId, invoiceId, str(form.get("paidOn")), str(form.get("method")) as CoproPaymentMethod);
    return t.invoices.marked;
  });
}

export async function deleteInvoiceAction(coproId: string, invoiceId: string, prev: FormState): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    await deleteInvoice(access, coproId, invoiceId);
    return t.invoices.deleted;
  });
}

// ---------- Tickets ----------

export async function createTicketAction(coproId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const building = str(form.get("buildingId"));
    const photos = await Promise.all(form.getAll("photos").filter((f): f is File => typeof f !== "string" && f.size > 0).map(async (f) => new Uint8Array(await f.arrayBuffer())));
    await createTicketAsStaff(access, coproId, { area: str(form.get("area")) as CoproTicketArea, title: str(form.get("title")), description: str(form.get("description")), buildingId: okId(building) ? building : null }, photos);
    return t.tickets.created;
  });
}

export async function updateTicketAction(ticketId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_TICKETS_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const assignee = form.has("assigneeId") ? str(form.get("assigneeId")) : undefined;
    await updateTicket(access, ticketId, {
      status: (str(form.get("status")) || undefined) as CoproTicketStatus | undefined,
      ...(assignee !== undefined && { assigneeId: okId(assignee) ? assignee : null }),
      ...(form.has("supplier") && { supplier: str(form.get("supplier")) }),
      comment: str(form.get("comment")),
    });
    return t.tickets.saved;
  });
}

// ---------- Assemblies ----------

export async function createAssemblyAction(coproId: string, prev: FormState, form: FormData): Promise<FormState> {
  let id: string | null = null;
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  const r = await run(guard, prev, async (access, t) => {
    const at = localDateTime(str(form.get("scheduledAt")));
    if (!at) return { error: t.act.date };
    id = (await createAssembly(access, coproId, { title: str(form.get("title")), kind: str(form.get("kind")) as CoproAssemblyKind, scheduledAt: at, place: str(form.get("place")), visioUrl: str(form.get("visio")) })).id;
    return t.ag.created;
  });
  if (id && !r.error) redirect(`/admin/syndic/${coproId}/assemblees/${id}`);
  return r;
}

export async function setQuorumAction(coproId: string, assemblyId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const bps = percentToBps(str(form.get("quorum")));
    if (bps === null) return { error: t.act.percent };
    await setAssemblyQuorum(access, coproId, assemblyId, bps);
    return t.act.saved;
  });
}

export async function addResolutionAction(coproId: string, assemblyId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const th = str(form.get("threshold")).trim();
    const hc = str(form.get("headcount")).trim();
    const thresholdBps = th ? percentToBps(th, 0.01) : null;
    const headcountBps = hc ? percentToBps(hc, 0.01) : null;
    if ((th && thresholdBps === null) || (hc && headcountBps === null)) return { error: t.act.percent };
    const keyId = str(form.get("keyId"));
    await addResolution(access, coproId, assemblyId, { title: str(form.get("title")), description: str(form.get("description")), keyId: okId(keyId) ? keyId : null, majority: str(form.get("majority")) as CoproMajority, thresholdBps, headcountBps });
    return t.act.saved;
  });
}

export async function deleteResolutionAction(coproId: string, assemblyId: string, resolutionId: string, prev: FormState): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    await deleteResolution(access, coproId, assemblyId, resolutionId);
    return t.act.deleted;
  });
}

export async function addDocumentAction(coproId: string, assemblyId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const bytes = await fileBytes(form, "file");
    if (!bytes) return { error: t.act.file };
    await addAssemblyDocument(access, coproId, assemblyId, str(form.get("title")), bytes);
    return t.ag.uploaded;
  });
}

export async function conveneAction(coproId: string, assemblyId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const opens = localDateTime(str(form.get("opens")));
    const closes = localDateTime(str(form.get("closes")));
    if (!opens || !closes) return { error: t.act.date };
    const r = await conveneAssembly(access, coproId, assemblyId, { voteOpensAt: opens, voteClosesAt: closes });
    return fill(t.ag.convened, { delivered: r.delivered, recipients: r.recipients });
  });
}

export async function closeAssemblyAction(coproId: string, assemblyId: string, prev: FormState): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    await closeAssembly(access, coproId, assemblyId);
    return t.ag.closed;
  });
}

export async function cancelAssemblyAction(coproId: string, assemblyId: string, prev: FormState): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    await cancelAssembly(access, coproId, assemblyId);
    return t.ag.cancelled;
  });
}

// ---------- Proxies (pouvoirs) ----------

export async function addProxyAction(coproId: string, assemblyId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const [lotId, giverId] = str(form.get("giver")).split(":");
    const holderId = str(form.get("holderId"));
    const holderName = str(form.get("holderName"));
    if (!okId(lotId) || !okId(giverId) || (holderId && !okId(holderId))) return { error: t.act.invalid };
    if (!holderId && !holderName) return { error: t.ag.proxyHolderMissing };
    await giveProxyAsStaff(access, coproId, assemblyId, { lotId, giverId, holderId: holderId || null, holderName: holderId ? null : holderName });
    return t.ag.proxyAdded;
  });
}

export async function revokeProxyAction(coproId: string, assemblyId: string, proxyId: string, prev: FormState): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    if (!okId(assemblyId) || !okId(proxyId)) return { error: t.act.invalid };
    await revokeProxyAsStaff(access, coproId, proxyId);
    return t.ag.proxyRevoked;
  });
}

/** The vote of a named person holding a proxy (not a copropriétaire), typed by an associé. */
export async function proxyVoteAction(coproId: string, assemblyId: string, proxyId: string, prev: FormState, form: FormData): Promise<FormState> {
  const guard = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in guard) return guard;
  return run(guard, prev, async (access, t) => {
    const resolutionId = str(form.get("resolutionId"));
    const choice = str(form.get("choice")) as CoproVoteChoice;
    if (!okId(assemblyId) || !okId(proxyId) || !okId(resolutionId) || !["FOR", "AGAINST", "ABSTAIN"].includes(choice)) return { error: t.act.invalid };
    await castProxyVoteAsStaff(access, coproId, { proxyId, resolutionId, choice });
    return t.ag.proxyVoteRecorded;
  });
}
