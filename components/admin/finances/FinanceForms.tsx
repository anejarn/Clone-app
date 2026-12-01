"use client";

import { Check, Lock, Paperclip, RefreshCw, Trash2, Undo2, Unlock } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useId, useState, useTransition, type ReactNode } from "react";
import {
  addAdjustmentAction,
  closeMonthAction,
  createExpenseAction,
  deleteExpenseAction,
  reapplyTermsAction,
  reopenMonthAction,
  reverseExpenseAction,
  saveFinanceSettingsAction,
  saveListingTermsAction,
  setSplitInputsAction,
  updateExpenseAction,
  uploadReceiptAction,
  validateExpenseAction,
  type FinanceFormState,
  type SimpleResult,
} from "@/app/admin/finances/actions";
import { Button } from "@/components/ui/Button";
import { EXPENSE_CATEGORIES } from "@/lib/finance/expense-form";
import { PLATFORM_SOURCES } from "@/lib/finance/platform-fees";
import type { StaffMessages } from "@/lib/i18n/staff";
import { fill } from "@/lib/i18n/staff/text";

/**
 * Finances' forms (ADMIN). The server actions check everything again (app/admin/finances/actions.ts). Their texts
 * come from the page, in the member's language (lib/i18n/staff `finances.forms`, labels from `finances`).
 */
type T = StaffMessages["finances"]["forms"];
export type FinanceLabels = Pick<StaffMessages["finances"], "beneficiary" | "commissionBase" | "promoBase" | "allocation" | "platforms" | "expenseCategory">;

const input =
  "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink aria-[invalid=true]:border-error";
const card = "rounded-lg border border-line bg-white p-4 md:p-6";

export function Notice({ state }: { state: { error?: string; message?: string } }) {
  if (state.error)
    return (
      <p role="alert" className="rounded-sm border border-error bg-[#fdecea] p-3 text-error">
        {state.error}
      </p>
    );
  if (state.message)
    return (
      <p role="status" className="rounded-sm bg-brand-tint p-3 font-medium text-brand-deep">
        {state.message}
      </p>
    );
  return null;
}

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (p: { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string }) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-micro font-medium">
        {label}
      </label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": hint || error ? `${id}-d` : undefined })}
      {(hint || error) && (
        <p id={`${id}-d`} className={`mt-1 text-caption ${error ? "text-error" : "text-ink-muted"}`}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

function useRun() {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<SimpleResult>({});
  const run = (fn: () => Promise<SimpleResult>, then?: (r: SimpleResult) => void) => {
    setResult({});
    start(async () => {
      const r = await fn();
      setResult(r);
      then?.(r);
    });
  };
  return { pending, result, run };
}

function Result({ r }: { r: SimpleResult }) {
  if (r.error)
    return (
      <p role="alert" className="text-caption text-error">
        {r.error}
      </p>
    );
  if (r.message)
    return (
      <p role="status" className="text-caption font-medium text-brand-deep">
        {r.message}
      </p>
    );
  return null;
}

// ---------- Expenses ----------

export interface ExpenseDefaults {
  listingId?: string;
  date?: string;
  category?: string;
  description?: string;
  supplier?: string;
  amount?: string;
  paidBy?: string;
  rebillToOwner?: string;
  ticketId?: string;
}

/** New expense (with its receipt) or a draft's changes. */
export function ExpenseForm({ listings, today, expenseId, defaults = {}, t, categories }: { listings: { id: string; title: string }[]; today: string; expenseId?: string; defaults?: ExpenseDefaults; t: T; categories: FinanceLabels["expenseCategory"] }) {
  const action = expenseId ? updateExpenseAction.bind(null, expenseId) : createExpenseAction;
  const [state, formAction, pending] = useActionState<FinanceFormState, FormData>(action, {});
  const v = (k: keyof ExpenseDefaults, d = "") => state.values?.[k] ?? defaults[k] ?? d;
  const e = (state.fieldErrors ?? {}) as Record<string, string>;
  return (
    <form action={formAction} key={expenseId ? undefined : (state.saved ?? 0)} noValidate className={`${card} space-y-4`} data-testid="expense-form" aria-label={expenseId ? t.editExpense : t.newExpense}>
      <h2 className="text-title-s font-semibold">{expenseId ? t.editDraft : t.newExpense}</h2>
      <Notice state={state} />
      {state.id && !expenseId && (
        <p>
          <Link href={`/admin/finances/depenses/${state.id}`} className="font-semibold underline underline-offset-2" data-testid="expense-created-link">
            {t.openToValidate}
          </Link>
        </p>
      )}
      <input type="hidden" name="ticketId" value={v("ticketId")} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t.listing} error={e.listingId}>
          {(p) => (
            <select {...p} name="listingId" defaultValue={v("listingId")} className={input}>
              <option value="">—</option>
              {listings.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t.date} error={e.date}>
          {(p) => <input {...p} name="date" type="date" max={today} defaultValue={v("date", today)} className={input} />}
        </Field>
        <Field label={t.category} error={e.category}>
          {(p) => (
            <select {...p} name="category" defaultValue={v("category", "REPAIR")} className={input}>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {categories[c]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t.amountTtc} hint={t.amountHint} error={e.amount}>
          {(p) => <input {...p} name="amount" inputMode="decimal" defaultValue={v("amount")} className={input} />}
        </Field>
        <div className="sm:col-span-2">
          <Field label={t.description} error={e.description}>
            {(p) => <input {...p} name="description" maxLength={500} defaultValue={v("description")} className={input} />}
          </Field>
        </div>
        <Field label={t.supplier} error={e.supplier}>
          {(p) => <input {...p} name="supplier" maxLength={120} defaultValue={v("supplier")} className={input} />}
        </Field>
        <Field label={t.paidBy} error={e.paidBy}>
          {(p) => (
            <select {...p} name="paidBy" defaultValue={v("paidBy", "SIGMA")} className={input}>
              <option value="SIGMA">Sigma</option>
              <option value="OWNER">{t.theOwner}</option>
            </select>
          )}
        </Field>
        <label className="flex min-h-11 items-center gap-2 sm:col-span-2">
          <input type="checkbox" name="rebillToOwner" defaultChecked={v("rebillToOwner", "on") === "on"} className="size-5 accent-brand" />
          {t.rebill}
        </label>
        {!expenseId && (
          <div className="sm:col-span-2">
            <Field label={t.receipt} hint={t.receiptHint}>
              {(p) => <input {...p} name="receipt" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="block w-full text-body" />}
            </Field>
          </div>
        )}
      </div>
      <Button type="submit" variant="primary" disabled={pending}>
        {expenseId ? t.saveChanges : t.saveDraft}
      </Button>
    </form>
  );
}

export function ReceiptUpload({ expenseId, replace, t }: { expenseId: string; replace: boolean; t: T }) {
  const { pending, result, run } = useRun();
  const id = useId();
  return (
    <form
      className="space-y-2"
      aria-live="polite"
      onSubmit={(ev) => {
        ev.preventDefault();
        const form = new FormData(ev.currentTarget);
        run(() => uploadReceiptAction(expenseId, form));
      }}
      data-testid="receipt-upload"
    >
      <label htmlFor={id} className="block text-micro font-medium">
        {replace ? t.replaceReceipt : t.addReceipt}
      </label>
      <input id={id} name="receipt" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="block w-full text-body" />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        <Paperclip className="size-4" aria-hidden="true" />
        {t.send}
      </Button>
      <Result r={result} />
    </form>
  );
}

export function ExpenseButtons({ expenseId, status, t }: { expenseId: string; status: "DRAFT" | "VALIDATED" | "REVERSED"; t: T }) {
  const { pending, result, run } = useRun();
  const router = useRouter();
  const [reason, setReason] = useState("");
  const reasonId = useId();
  return (
    <div className="space-y-3" aria-live="polite">
      {status === "DRAFT" && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="primary" size="sm" disabled={pending} onClick={() => confirm(t.confirmValidate) && run(() => validateExpenseAction(expenseId))} data-testid="expense-validate">
            <Check className="size-4" aria-hidden="true" />
            {t.validate}
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => confirm(t.confirmDelete) && run(() => deleteExpenseAction(expenseId), (r) => !r.error && router.push("/admin/finances/depenses"))}>
            <Trash2 className="size-4" aria-hidden="true" />
            {t.deleteDraft}
          </Button>
        </div>
      )}
      {status === "VALIDATED" && (
        <div className="space-y-2">
          <label htmlFor={reasonId} className="block text-micro font-medium">
            {t.reverseReason}
          </label>
          <input id={reasonId} value={reason} onChange={(ev) => setReason(ev.target.value)} maxLength={500} className={input} />
          <Button type="button" variant="outline" size="sm" disabled={pending || reason.trim().length < 2} onClick={() => confirm(t.confirmReverse) && run(() => reverseExpenseAction(expenseId, reason))}>
            <Undo2 className="size-4" aria-hidden="true" />
            {t.reverse}
          </Button>
        </div>
      )}
      <Result r={result} />
    </div>
  );
}

// ---------- Closing ----------

export function MonthClosing({ month, label, closed, closable, warnings, t }: { month: string; label: string; closed: boolean; closable: boolean; warnings: string[]; t: T }) {
  const { pending, result, run } = useRun();
  const [reason, setReason] = useState("");
  const reasonId = useId();
  return (
    <div className="space-y-2" aria-live="polite" data-testid="month-closing">
      {closed ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-60 flex-1">
            <label htmlFor={reasonId} className="mb-1 block text-micro font-medium">
              {t.reopenReason}
            </label>
            <input id={reasonId} value={reason} onChange={(ev) => setReason(ev.target.value)} maxLength={500} className={input} />
          </div>
          <Button type="button" variant="outline" size="sm" disabled={pending || reason.trim().length < 2} onClick={() => confirm(fill(t.confirmReopen, { month: label })) && run(() => reopenMonthAction(month, reason))}>
            <Unlock className="size-4" aria-hidden="true" />
            {t.reopen}
          </Button>
        </div>
      ) : closable ? (
        <Button
          type="button"
          variant="dark"
          size="sm"
          disabled={pending}
          data-testid="close-month"
          onClick={() => confirm(`${fill(t.confirmClose, { month: label })}${warnings.length ? `\n\n${fill(t.closeWarning, { warnings: warnings.join(" ; ") })}` : ""}\n\n${t.closeText}`) && run(() => closeMonthAction(month))}
        >
          <Lock className="size-4" aria-hidden="true" />
          {fill(t.close, { month: label })}
        </Button>
      ) : (
        <p className="text-caption text-ink-muted">{t.notClosable}</p>
      )}
      <Result r={result} />
    </div>
  );
}

// ---------- A booking's split ----------

export function SplitInputsForm({ bookingId, defaults, foreignCurrency, direct, t }: { bookingId: string; defaults: { gross: string; platformFee: string; fxRate: string; note: string }; foreignCurrency: string | null; direct: boolean; t: T }) {
  const [state, formAction, pending] = useActionState<FinanceFormState, FormData>(setSplitInputsAction.bind(null, bookingId), {});
  const v = (k: keyof typeof defaults) => state.values?.[k] ?? defaults[k];
  const e = (state.fieldErrors ?? {}) as Record<string, string>;
  return (
    <form action={formAction} noValidate className="space-y-3 rounded-sm border border-line-soft p-3" data-testid="split-inputs" aria-label={t.splitLabel}>
      <p className="text-caption text-ink-muted">{t.splitHelp}</p>
      <Notice state={state} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t.grossPaid} hint={t.grossHint} error={e.gross}>
          {(p) => <input {...p} name="gross" inputMode="decimal" defaultValue={v("gross")} className={input} />}
        </Field>
        {!direct && (
          <Field label={t.fee} hint={t.feeHint} error={e.platformFee}>
            {(p) => <input {...p} name="platformFee" inputMode="decimal" defaultValue={v("platformFee")} className={input} />}
          </Field>
        )}
        {foreignCurrency && (
          <Field label={fill(t.fxRate, { currency: foreignCurrency })} hint={t.fxHint} error={e.fxRate}>
            {(p) => <input {...p} name="fxRate" inputMode="decimal" defaultValue={v("fxRate")} className={input} />}
          </Field>
        )}
        <div className="sm:col-span-2">
          <Field label={t.note} error={e.note}>
            {(p) => <input {...p} name="note" maxLength={500} defaultValue={v("note")} className={input} />}
          </Field>
        </div>
      </div>
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {t.recompute}
      </Button>
    </form>
  );
}

export function ReapplyTermsButton({ bookingId, t }: { bookingId: string; t: T }) {
  const { pending, result, run } = useRun();
  return (
    <div className="space-y-1" aria-live="polite">
      <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => confirm(t.confirmReapply) && run(() => reapplyTermsAction(bookingId))}>
        <RefreshCw className="size-4" aria-hidden="true" />
        {t.reapply}
      </Button>
      <Result r={result} />
    </div>
  );
}

// ---------- Settings ----------

export function FinanceSettingsForm({ defaults, t, labels }: { defaults: Record<string, string>; t: T; labels: FinanceLabels }) {
  const [state, formAction, pending] = useActionState<FinanceFormState, FormData>(saveFinanceSettingsAction, {});
  const v = (k: string) => state.values?.[k] ?? defaults[k] ?? "";
  const e = (state.fieldErrors ?? {}) as Record<string, string>;
  return (
    <form action={formAction} noValidate className={`${card} space-y-4`} data-testid="finance-settings" aria-label={t.settingsLabel}>
      <h2 className="text-title-s font-semibold">{t.rules}</h2>
      <Notice state={state} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t.cleaningBy} hint={t.cleaningHint} error={e.cleaningBeneficiary}>
          {(p) => (
            <select {...p} name="cleaningBeneficiary" defaultValue={v("cleaningBeneficiary")} className={input}>
              {(["SIGMA", "OWNER"] as const).map((b) => (
                <option key={b} value={b}>
                  {labels.beneficiary[b]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t.base} error={e.commissionBase}>
          {(p) => (
            <select {...p} name="commissionBase" defaultValue={v("commissionBase")} className={input}>
              {(["NET_EXCL_CLEANING", "GROSS_EXCL_CLEANING"] as const).map((b) => (
                <option key={b} value={b}>
                  {labels.commissionBase[b]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t.promoBase} hint={t.promoBaseHint} error={e.promoBase}>
          {(p) => (
            <select {...p} name="promoBase" defaultValue={v("promoBase") || "AFTER_DISCOUNT"} className={input}>
              {(["AFTER_DISCOUNT", "BEFORE_DISCOUNT"] as const).map((b) => (
                <option key={b} value={b}>
                  {labels.promoBase[b]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t.straddle} error={e.allocation}>
          {(p) => (
            <select {...p} name="allocation" defaultValue={v("allocation")} className={input}>
              {(["NIGHTS", "CHECKOUT"] as const).map((b) => (
                <option key={b} value={b}>
                  {labels.allocation[b]}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <fieldset className="space-y-2">
        <legend className="font-semibold">{t.fees}</legend>
        <p className="text-caption text-ink-muted">{t.feesHelp}</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {PLATFORM_SOURCES.map((p) => (
            <Field key={p} label={labels.platforms[p]} error={e[`fee_${p}`]}>
              {(f) => <input {...f} name={`fee_${p}`} inputMode="decimal" defaultValue={v(`fee_${p}`)} className={input} />}
            </Field>
          ))}
        </div>
      </fieldset>
      <Button type="submit" variant="primary" disabled={pending}>
        {t.save}
      </Button>
    </form>
  );
}

export function ListingTermsForm({ listingId, sublease, defaults, t }: { listingId: string; sublease: boolean; defaults: { cleaningFeeBeneficiary: string; subleaseRent: string; subleaseRentFrom: string }; t: T }) {
  const [state, formAction, pending] = useActionState<FinanceFormState, FormData>(saveListingTermsAction.bind(null, listingId), {});
  const v = (k: keyof typeof defaults) => state.values?.[k] ?? defaults[k];
  const e = (state.fieldErrors ?? {}) as Record<string, string>;
  return (
    <form action={formAction} noValidate className="flex flex-wrap items-end gap-3" data-testid="listing-terms" data-listing={listingId}>
      {!sublease && (
        <div className="min-w-48">
          <Field label={t.cleaningKept} error={e.cleaningFeeBeneficiary}>
            {(p) => (
              <select {...p} name="cleaningFeeBeneficiary" defaultValue={v("cleaningFeeBeneficiary")} className={input}>
                <option value="">{t.orgRule}</option>
                <option value="SIGMA">Sigma</option>
                <option value="OWNER">{t.theOwner}</option>
              </select>
            )}
          </Field>
        </div>
      )}
      {sublease && (
        <>
          <div className="w-40">
            <Field label={t.rent} error={e.subleaseRent}>
              {(p) => <input {...p} name="subleaseRent" inputMode="decimal" defaultValue={v("subleaseRent")} className={input} />}
            </Field>
          </div>
          <div className="w-44">
            <Field label={t.rentFrom} error={e.subleaseRentFrom}>
              {(p) => <input {...p} name="subleaseRentFrom" type="date" defaultValue={v("subleaseRentFrom")} className={input} />}
            </Field>
          </div>
        </>
      )}
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {t.save}
      </Button>
      {(state.error || state.message) && (
        <div className="w-full">
          <Notice state={state} />
        </div>
      )}
    </form>
  );
}

export function AdjustmentForm({ listings, months, t }: { listings: { id: string; title: string }[]; months: string[]; t: T }) {
  const [state, formAction, pending] = useActionState<FinanceFormState, FormData>(addAdjustmentAction, {});
  const v = (k: string, d = "") => state.values?.[k] ?? d;
  const e = (state.fieldErrors ?? {}) as Record<string, string>;
  return (
    <form action={formAction} key={state.saved ?? 0} noValidate className={`${card} space-y-4`} data-testid="adjustment-form" aria-label={t.adjustment}>
      <h2 className="text-title-s font-semibold">{t.adjustment}</h2>
      <p className="text-caption text-ink-muted">{t.adjustmentHelp}</p>
      <Notice state={state} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t.listing} error={e.listingId}>
          {(p) => (
            <select {...p} name="listingId" defaultValue={v("listingId")} className={input}>
              <option value="">—</option>
              {listings.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t.month} error={e.month}>
          {(p) => (
            <select {...p} name="month" defaultValue={v("month", months[0])} className={input}>
              {months.map((m) => (
                <option key={m} value={m}>
                  {m.slice(5, 7)}/{m.slice(0, 4)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t.direction} error={e.direction}>
          {(p) => (
            <select {...p} name="direction" defaultValue={v("direction", "credit")} className={input}>
              <option value="credit">{t.credit}</option>
              <option value="debit">{t.debit}</option>
            </select>
          )}
        </Field>
        <Field label={t.amount} error={e.amount}>
          {(p) => <input {...p} name="amount" inputMode="decimal" defaultValue={v("amount")} className={input} />}
        </Field>
        <div className="sm:col-span-2">
          <Field label={t.reason} error={e.reason}>
            {(p) => <input {...p} name="reason" maxLength={300} defaultValue={v("reason")} className={input} />}
          </Field>
        </div>
      </div>
      <Button type="submit" variant="primary" disabled={pending}>
        {t.postAdjustment}
      </Button>
    </form>
  );
}
