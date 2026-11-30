"use server";

import { fill, plural, staffMessages } from "@/lib/i18n/staff";
import { refresh } from "next/cache";
import { FINANCES_PATH } from "@/lib/admin/sections";
import { todayInTimeZone } from "@/lib/dates";
import { expenseFormValues, parseExpense, type ExpenseFieldErrors } from "@/lib/finance/expense-form";
import { ADJUSTMENT_KEYS, formValues, LISTING_TERMS_KEYS, parseAdjustment, parseListingTerms, parseSettings, parseSplitInputs, SETTINGS_KEYS, SPLIT_INPUT_KEYS, type FieldErrors } from "@/lib/finance/forms";
import { FINANCE_TIMEZONE, isMonth, monthShort } from "@/lib/finance/months";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { reapplyBookingTerms, setBookingFinanceInputs } from "@/lib/server/finance/bookings";
import { attachReceipt, createExpense, deleteExpense, MAX_RECEIPT_BYTES, reverseExpense, updateExpense, validateExpense } from "@/lib/server/finance/expenses";
import { addManualAdjustment, closeMonth, reopenMonth, saveFinanceSettings, saveListingTerms } from "@/lib/server/finance/ledger";
import { generateMonthStatements, generateStatement, MAX_LOGO_BYTES, recordOwnerPayout, reverseOwnerPayout, saveStatementBranding } from "@/lib/server/finance/statements";
import { parseRate } from "@/lib/finance/fx";
import { dirhamsToCentimes } from "@/lib/money";
import { ID_RE } from "@/lib/server/schemas";

/**
 * Finances (Lot 6). Every action checks the session, the role (associés: the roles of /admin/finances) and double
 * authentification again, then works only on the caller's organization (another organization's row is
 * « introuvable »). Rules, journal and audit: lib/server/finance/.
 */

export interface FinanceFormState {
  error?: string;
  message?: string;
  fieldErrors?: FieldErrors | ExpenseFieldErrors;
  values?: Record<string, string>;
  /** Bumped on success, to reset the form. */
  saved?: number;
  /** The expense created. */
  id?: string;
}

export interface SimpleResult {
  error?: string;
  message?: string;
}

/** The flash messages in the member's language (lib/i18n/staff `finances.act`). */
const texts = (a: { user: { locale?: Parameters<typeof staffMessages>[0] } }) => staffMessages(a.user.locale).finances.act;
type Texts = ReturnType<typeof texts>;

const ok = (id: unknown): id is string => typeof id === "string" && ID_RE.test(id);
const today = () => todayInTimeZone(FINANCE_TIMEZONE).toISOString().slice(0, 10);

/** An AppError becomes the message shown in the form; anything else is a bug and is thrown. */
function failure(e: unknown): { error: string } {
  if (e instanceof AppError) return { error: e.message };
  throw e;
}
const errorMessage = (e: unknown) => failure(e).error;

async function receiptBytes(form: FormData, t: Texts): Promise<Uint8Array | null | { error: string }> {
  const file = form.get("receipt");
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > MAX_RECEIPT_BYTES) return { error: fill(t.receiptTooBig, { max: MAX_RECEIPT_BYTES / 1024 / 1024 }) };
  return new Uint8Array(await file.arrayBuffer());
}

export async function createExpenseAction(prev: FinanceFormState, form: FormData): Promise<FinanceFormState> {
  const access = await requireAdminAction(FINANCES_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  const values = expenseFormValues(form);
  const parsed = parseExpense(values, { today: today() });
  if (!parsed.ok) return { error: t.fixFields, fieldErrors: parsed.fieldErrors, values };
  const receipt = await receiptBytes(form, t);
  if (receipt && "error" in receipt) return { ...receipt, values };
  try {
    const { id } = await createExpense(access, parsed.input, receipt);
    refresh();
    return { message: t.draftSaved, saved: (prev.saved ?? 0) + 1, id };
  } catch (e) {
    return { error: errorMessage(e), values };
  }
}

export async function updateExpenseAction(id: string, prev: FinanceFormState, form: FormData): Promise<FinanceFormState> {
  const access = await requireAdminAction(FINANCES_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(id)) return { error: t.notFound };
  const values = expenseFormValues(form);
  const parsed = parseExpense(values, { today: today() });
  if (!parsed.ok) return { error: t.fixFields, fieldErrors: parsed.fieldErrors, values };
  try {
    await updateExpense(access, id, parsed.input);
  } catch (e) {
    return { error: errorMessage(e), values };
  }
  refresh();
  return { message: t.changed, saved: (prev.saved ?? 0) + 1 };
}

export async function deleteExpenseAction(id: string): Promise<SimpleResult> {
  const access = await requireAdminAction(FINANCES_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(id)) return { error: t.notFound };
  try {
    await deleteExpense(access, id);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  refresh();
  return { message: t.draftDeleted };
}

export async function uploadReceiptAction(id: string, form: FormData): Promise<SimpleResult> {
  const access = await requireAdminAction(FINANCES_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(id)) return { error: t.notFound };
  const bytes = await receiptBytes(form, t);
  if (!bytes) return { error: t.chooseReceipt };
  if ("error" in bytes) return bytes;
  try {
    await attachReceipt(access, id, bytes);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  refresh();
  return { message: t.receiptAdded };
}

export async function validateExpenseAction(id: string): Promise<SimpleResult> {
  const access = await requireAdminAction(FINANCES_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(id)) return { error: t.notFound };
  try {
    const r = await validateExpense(access, id);
    refresh();
    if (r.pendingApproval) return { message: t.pendingApproval };
    return { message: fill(t.validated, { month: monthShort(r.period) }) };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function reverseExpenseAction(id: string, reason: string): Promise<SimpleResult> {
  const access = await requireAdminAction(FINANCES_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(id) || typeof reason !== "string") return { error: t.notFound };
  try {
    await reverseExpense(access, id, reason);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  refresh();
  return { message: t.reversed };
}

export async function closeMonthAction(month: string): Promise<SimpleResult> {
  const access = await requireAdminAction(FINANCES_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!isMonth(month)) return { error: t.invalidMonth };
  try {
    const { rents } = await closeMonth(access, month);
    refresh();
    const closed = `${fill(t.monthClosed, { month: monthShort(month) })}${rents ? plural(t.rents, rents, access.user.locale) : ""}`;
    // Lot 6b: the month's statements are generated at once (after the closing is committed). A failure here doesn't
    // undo the closing: « Générer les relevés » (Finances → Relevés) does it again.
    try {
      const { created } = await generateMonthStatements(access, month);
      return { message: created ? fill(plural(t.statementsGenerated, created, access.user.locale), { closed }) : fill(t.closedOnly, { closed }) };
    } catch (e) {
      if (!(e instanceof AppError)) console.error(e);
      return { message: fill(t.statementsFailed, { closed }) };
    }
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function reopenMonthAction(month: string, reason: string): Promise<SimpleResult> {
  const access = await requireAdminAction(FINANCES_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!isMonth(month) || typeof reason !== "string") return { error: t.invalidMonth };
  try {
    await reopenMonth(access, month, reason);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  refresh();
  return { message: fill(t.reopened, { month: monthShort(month) }) };
}

export async function setSplitInputsAction(bookingId: string, prev: FinanceFormState, form: FormData): Promise<FinanceFormState> {
  const access = await requireAdminAction(FINANCES_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(bookingId)) return { error: t.bookingNotFound };
  const values = formValues(form, SPLIT_INPUT_KEYS);
  const parsed = parseSplitInputs(values);
  if (!parsed.ok) return { error: t.fixFields, fieldErrors: parsed.fieldErrors, values };
  try {
    await setBookingFinanceInputs(access, bookingId, { ...parsed.value });
  } catch (e) {
    return { error: errorMessage(e), values };
  }
  refresh();
  return { message: t.splitRecomputed, saved: (prev.saved ?? 0) + 1 };
}

export async function reapplyTermsAction(bookingId: string): Promise<SimpleResult> {
  const access = await requireAdminAction(FINANCES_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(bookingId)) return { error: t.bookingNotFound };
  try {
    await reapplyBookingTerms(access, bookingId);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  refresh();
  return { message: t.termsReapplied };
}

export async function saveFinanceSettingsAction(prev: FinanceFormState, form: FormData): Promise<FinanceFormState> {
  const access = await requireAdminAction(FINANCES_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  const values = formValues(form, SETTINGS_KEYS);
  const parsed = parseSettings(values);
  if (!parsed.ok) return { error: t.fixFields, fieldErrors: parsed.fieldErrors, values };
  try {
    await saveFinanceSettings(access, parsed.value);
  } catch (e) {
    return { error: errorMessage(e), values };
  }
  refresh();
  return { message: t.settingsSaved, saved: (prev.saved ?? 0) + 1 };
}

export async function saveListingTermsAction(listingId: string, prev: FinanceFormState, form: FormData): Promise<FinanceFormState> {
  const access = await requireAdminAction(FINANCES_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(listingId)) return { error: t.listingNotFound };
  const values = formValues(form, LISTING_TERMS_KEYS);
  const parsed = parseListingTerms(values);
  if (!parsed.ok) return { error: t.fixFields, fieldErrors: parsed.fieldErrors, values };
  try {
    await saveListingTerms(access, { listingId, ...parsed.value });
  } catch (e) {
    return { error: errorMessage(e), values };
  }
  refresh();
  return { message: t.termsSaved, saved: (prev.saved ?? 0) + 1 };
}

export async function addAdjustmentAction(prev: FinanceFormState, form: FormData): Promise<FinanceFormState> {
  const access = await requireAdminAction(FINANCES_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  const values = formValues(form, ADJUSTMENT_KEYS);
  const parsed = parseAdjustment(values);
  if (!parsed.ok) return { error: t.fixFields, fieldErrors: parsed.fieldErrors, values };
  try {
    await addManualAdjustment(access, parsed.value);
  } catch (e) {
    return { error: errorMessage(e), values };
  }
  refresh();
  return { message: t.adjustmentPosted, saved: (prev.saved ?? 0) + 1 };
}

// ---------- Owner statements and transfers (Lot 6b) ----------

export async function generateStatementsAction(month: string): Promise<SimpleResult> {
  const access = await requireAdminAction(FINANCES_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!isMonth(month)) return { error: t.invalidMonth };
  try {
    const { created, unchanged } = await generateMonthStatements(access, month);
    refresh();
    return { message: `${plural(t.generated, created, access.user.locale)}${unchanged ? plural(t.unchanged, unchanged, access.user.locale) : ""}.` };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

/** A new version of one owner's statement, even when its figures didn't change (e.g. a new header). */
export async function regenerateStatementAction(ownerId: string, month: string): Promise<SimpleResult> {
  const access = await requireAdminAction(FINANCES_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(ownerId) || !isMonth(month)) return { error: t.ownerNotFound };
  try {
    const r = await generateStatement(access, ownerId, month, { force: true });
    refresh();
    return { message: fill(t.versionGenerated, { month: monthShort(month), version: r.version }) };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

const PAYOUT_KEYS = ["paidOn", "reference", "amount"] as const;

export async function recordPayoutAction(ownerId: string, month: string, prev: FinanceFormState, form: FormData): Promise<FinanceFormState> {
  const access = await requireAdminAction(FINANCES_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  const values = formValues(form, PAYOUT_KEYS);
  if (!ok(ownerId) || !isMonth(month)) return { error: t.ownerNotFound, values };
  const fieldErrors: Record<string, string> = {};
  const amountCents = dirhamsToCentimes(values.amount ?? "");
  if (!amountCents) fieldErrors.amount = t.amountHint;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.paidOn ?? "")) fieldErrors.paidOn = t.paidOnRequired;
  if ((values.reference ?? "").trim().length < 2) fieldErrors.reference = t.referenceRequired;
  if (Object.keys(fieldErrors).length) return { error: t.fixFields, fieldErrors, values };
  try {
    await recordOwnerPayout(access, { ownerId, month, paidOn: values.paidOn, reference: values.reference, amountCents: amountCents! });
  } catch (e) {
    return { error: errorMessage(e), values };
  }
  refresh();
  return { message: t.payoutSaved, saved: (prev.saved ?? 0) + 1 };
}

export async function reversePayoutAction(id: string, reason: string): Promise<SimpleResult> {
  const access = await requireAdminAction(FINANCES_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (!ok(id) || typeof reason !== "string") return { error: t.payoutNotFound };
  try {
    await reverseOwnerPayout(access, id, reason);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  refresh();
  return { message: t.payoutReversed };
}

const BRANDING_KEYS = ["legalName", "legalAddress", "ice", "rcNumber", "taxIdNumber", "eurRate", "removeLogo"] as const;

export async function saveBrandingAction(prev: FinanceFormState, form: FormData): Promise<FinanceFormState> {
  const access = await requireAdminAction(FINANCES_PATH).catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  const values = formValues(form, BRANDING_KEYS);
  const rateText = (values.eurRate ?? "").trim();
  const eurRateMicros = rateText ? parseRate(rateText) : null;
  if (rateText && eurRateMicros === null) return { error: t.fixFields, fieldErrors: { eurRate: t.eurRateHint }, values };
  const file = form.get("logo");
  let logo: Uint8Array | "remove" | null = values.removeLogo === "on" ? "remove" : null;
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_LOGO_BYTES) return { error: t.logoTooBig, values };
    logo = new Uint8Array(await file.arrayBuffer());
  }
  try {
    await saveStatementBranding(access, { legalName: values.legalName ?? "", legalAddress: values.legalAddress ?? "", ice: values.ice ?? "", rcNumber: values.rcNumber ?? "", taxIdNumber: values.taxIdNumber ?? "", eurRateMicros }, logo);
  } catch (e) {
    return { error: errorMessage(e), values };
  }
  refresh();
  return { message: t.headerSaved, saved: (prev.saved ?? 0) + 1 };
}
