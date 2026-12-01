"use client";

import Link from "next/link";
import { useActionState, useId, useState, type ReactNode } from "react";
import type { DeleteRuleState, RuleFormState } from "@/app/admin/prix/actions";
import { Button } from "@/components/ui/Button";
import {
  ADJUSTMENT_TYPES,
  RULE_KINDS,
  RULE_LIMITS,
  type RuleFieldErrors,
  type RuleFieldName,
  type RuleValues,
} from "@/lib/admin/price-rule-form";
import type { StaffLocale, StaffMessages } from "@/lib/i18n/staff";
import { fill, priceText } from "@/lib/i18n/staff/text";

/** Texts in the member's language, from the page (lib/i18n/staff `prices`). */
type T = StaffMessages["prices"];
import type { RuleListingOption } from "@/lib/server/admin/prices";

const input =
  "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink aria-[invalid=true]:border-error";

/**
 * Create / edit form of a season or an event (Prix). Validation is the server's (lib/admin/price-rule-form.ts,
 * lib/server/admin/prices.ts); after an error the action sends the typed values back and the fields are drawn
 * again from them.
 */
export function RuleForm({
  action,
  listings,
  initial,
  submitLabel,
  t,
  locale,
}: {
  action: (prev: RuleFormState, form: FormData) => Promise<RuleFormState>;
  listings: RuleListingOption[];
  initial: RuleValues;
  submitLabel: string;
  t: T;
  locale: StaffLocale;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const values = state.values ?? initial;
  const errors = state.fieldErrors ?? {};
  return (
    <form action={formAction} noValidate className="space-y-6" aria-describedby={state.error ? "rule-error" : undefined} data-testid="rule-form">
      {state.error && (
        <div id="rule-error" role="alert" className="rounded-lg border border-error bg-[#fdecea] p-4 text-error">
          <p className="font-semibold">{state.error}</p>
          {Object.keys(errors).length > 0 && (
            <ul className="mt-2 list-disc ps-5">
              {Object.entries(errors).map(([k, m]) => (
                <li key={k}>{m}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {/* Drawn again from the values sent back after each answer (React resets the form). */}
      <Fields key={JSON.stringify(values)} listings={listings} values={values} errors={errors} t={t} locale={locale} />
      <label className="block">
        <span className="mb-1 block font-medium">{t.form.priceReason}</span>
        <input name="priceReason" maxLength={500} className={input} />
      </label>
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Link href="/admin/prix" className="inline-flex h-12 items-center justify-center rounded-sm px-6 font-semibold underline underline-offset-2">
          {t.form.cancel}
        </Link>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? t.form.saving : submitLabel}
        </Button>
      </div>
    </form>
  );
}

function Fields({ listings, values, errors, t, locale }: { listings: RuleListingOption[]; values: RuleValues; errors: RuleFieldErrors; t: T; locale: StaffLocale }) {
  const f = t.form;
  const v = (k: Exclude<RuleFieldName, "listingIds">) => values[k] ?? "";
  const [adjustment, setAdjustment] = useState(v("adjustmentType") || "PERCENT");
  const [scope, setScope] = useState(v("scope") || "ALL");
  const checked = new Set(values.listingIds ?? []);
  const scopeId = useId();

  return (
    <div className="space-y-6">
      <Section title={f.what}>
        <Field name="kind" label={f.type} error={errors.kind}>
          {(p) => (
            <select {...p} name="kind" required defaultValue={v("kind") || "SEASON"} className={input}>
              {RULE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t.kind[k]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field name="name" label={f.name} hint={f.nameHint} error={errors.name}>
          {(p) => <input {...p} name="name" required maxLength={RULE_LIMITS.name} defaultValue={v("name")} autoComplete="off" className={input} />}
        </Field>
        <Field name="startDate" label={f.start} error={errors.startDate}>
          {(p) => <input {...p} type="date" name="startDate" required defaultValue={v("startDate")} className={input} />}
        </Field>
        <Field name="endDate" label={f.end} hint={f.endHint} error={errors.endDate}>
          {(p) => <input {...p} type="date" name="endDate" required defaultValue={v("endDate")} className={input} />}
        </Field>
        <label className="flex items-start gap-3 sm:col-span-2">
          <input type="checkbox" name="recurring" defaultChecked={v("recurring") === "on"} className="mt-1 size-4 accent-brand" />
          <span>
            {f.recurring}
            <span className="block text-caption text-ink-muted">{f.recurringHint}</span>
          </span>
        </label>
      </Section>

      <Section title={f.price} intro={f.priceIntro}>
        <Field name="adjustmentType" label={f.adjustment} error={errors.adjustmentType}>
          {(p) => (
            <select {...p} name="adjustmentType" required value={adjustment} onChange={(e) => setAdjustment(e.target.value)} className={input}>
              {ADJUSTMENT_TYPES.map((k) => (
                <option key={k} value={k}>
                  {t.adjustmentType[k]}
                </option>
              ))}
            </select>
          )}
        </Field>
        {adjustment === "FIXED" ? (
          <Field name="fixed" label={f.fixed} error={errors.fixed}>
            {(p) => <input {...p} name="fixed" inputMode="decimal" required defaultValue={v("fixed")} className={input} />}
          </Field>
        ) : (
          <Field name="percent" label={f.percent} hint={f.percentHint} error={errors.percent}>
            {(p) => <input {...p} name="percent" inputMode="text" required defaultValue={v("percent")} autoComplete="off" className={input} />}
          </Field>
        )}
        <Field name="minNights" label={f.minNights} hint={f.minNightsHint} error={errors.minNights}>
          {(p) => <input {...p} name="minNights" inputMode="numeric" defaultValue={v("minNights")} className={input} />}
        </Field>
        <Field name="priority" label={f.priority} hint={f.priorityHint} error={errors.priority}>
          {(p) => <input {...p} name="priority" inputMode="numeric" defaultValue={v("priority") || "0"} className={input} />}
        </Field>
      </Section>

      <fieldset className="rounded-lg border border-line bg-white p-4 md:p-6" aria-describedby={errors.listingIds ? `${scopeId}-error` : undefined}>
        <legend className="px-1 text-title-s font-semibold">{f.scope}</legend>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:gap-6">
          <label className="flex items-center gap-2">
            <input type="radio" name="scope" value="ALL" checked={scope === "ALL"} onChange={() => setScope("ALL")} className="size-4 accent-brand" />
            {f.all}
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="scope" value="SELECTED" checked={scope === "SELECTED"} onChange={() => setScope("SELECTED")} className="size-4 accent-brand" />
            {f.selected}
          </label>
        </div>
        {errors.listingIds && (
          <p id={`${scopeId}-error`} className="mt-2 text-caption text-error">
            {errors.listingIds}
          </p>
        )}
        {scope === "SELECTED" && (
          <ul className="mt-3 max-h-80 divide-y divide-line overflow-y-auto rounded-sm border border-line" data-testid="rule-listings">
            {listings.map((l) => (
              <li key={l.id}>
                <label className="flex items-start gap-3 p-3">
                  <input type="checkbox" name="listingIds" value={l.id} defaultChecked={checked.has(l.id)} className="mt-1 size-4 shrink-0 accent-brand" />
                  <span className="min-w-0">
                    <span className="block break-words">{l.title}</span>
                    <span className="block text-caption text-ink-muted">
                      {fill(f.base, { place: l.placeName, price: priceText(l.priceCents, locale) })}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>
    </div>
  );
}

/** Deletes the rule (ADMIN), after a confirmation box: prices go back to the other rules or the base price. */
export function DeleteRuleForm({ action, t }: { action: (prev: DeleteRuleState, form: FormData) => Promise<DeleteRuleState>; t: T["form"] }) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-3 rounded-lg border border-line bg-white p-4 md:p-6">
      <h2 className="text-title-s font-semibold">{t.deleteTitle}</h2>
      <p className="text-ink-muted">{t.deleteHelp}</p>
      {state.error && (
        <p role="alert" className="rounded-sm border border-error bg-[#fdecea] p-3 text-error">
          {state.error}
        </p>
      )}
      <label className="block">
        <span className="mb-1 block font-medium">{t.priceReason}</span>
        <input name="priceReason" maxLength={500} className={input} />
      </label>
      <label className="flex items-start gap-3">
        <input type="checkbox" name="confirm" className="mt-1 size-4 accent-brand" />
        <span>{t.confirm}</span>
      </label>
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? t.wait : t.delete}
      </Button>
    </form>
  );
}

function Section({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <fieldset className="rounded-lg border border-line bg-white p-4 md:p-6">
      <legend className="px-1 text-title-s font-semibold">{title}</legend>
      {intro && <p className="mt-1 text-ink-muted">{intro}</p>}
      <div className="mt-3 grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

type FieldProps = { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string };

function Field({ name, label, hint, error, className, children }: { name: string; label: string; hint?: string; error?: string; className?: string; children: (props: FieldProps) => ReactNode }) {
  const id = `${useId()}-${name}`;
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-micro font-medium">
        {label}
      </label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": described })}
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-caption text-ink-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-caption text-error">
          {error}
        </p>
      )}
    </div>
  );
}
