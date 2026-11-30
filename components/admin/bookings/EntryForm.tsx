"use client";

import Link from "next/link";
import { useActionState, useId, useState, type ReactNode } from "react";
import type { EntryState } from "@/app/admin/reservations/actions";
import { Button } from "@/components/ui/Button";
import { directAmounts, ENTRY_LIMITS, type EntryFieldErrors, type EntryFieldName, type EntryKind, type EntryValues } from "@/lib/admin/booking-form";
import { CHANNELS, PLATFORM_SOURCES } from "@/lib/admin/booking-sources";
import { daysBetween, parseDay } from "@/lib/admin/calendar";
import type { StaffLocale, StaffMessages } from "@/lib/i18n/staff";
import { fill, plural, priceText } from "@/lib/i18n/staff/text";
import { centimesToDirhams, dirhamsToCentimes } from "@/lib/money";
import type { PricingRule } from "@/lib/pricing";
import type { EntryListing } from "@/lib/server/admin/bookings";

const input =
  "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink aria-[invalid=true]:border-error";
const area = `${input} h-auto min-h-24 py-2`;

/** The form's texts in the member's language (lib/i18n/staff `bookings`, `common`), passed by the page. */
export type EntryTexts = Pick<StaffMessages["bookings"], "entry" | "source" | "channel"> & Pick<StaffMessages["common"], "nights" | "guests">;

/**
 * Typing a booking by hand (Réservations → Nouvelle saisie): a direct booking, a platform booking or an owner
 * block. Validation and every rule are the server's (lib/admin/booking-form.ts, lib/server/admin/bookings.ts); the
 * price shown under a direct booking is computed with the same function the server uses (directAmounts), with the
 * organization's seasons and events (`rules`).
 */
export function EntryForm({
  kind,
  action,
  listings,
  rules,
  initial,
  t,
  locale,
}: {
  kind: EntryKind;
  action: (prev: EntryState, form: FormData) => Promise<EntryState>;
  listings: EntryListing[];
  rules: PricingRule[];
  initial: EntryValues;
  t: EntryTexts;
  locale: StaffLocale;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const values = state.values ?? initial;
  const errors = state.fieldErrors ?? {};
  return (
    <form action={formAction} noValidate className="space-y-6" aria-describedby={state.error ? "entry-error" : undefined} data-testid="entry-form" data-kind={kind}>
      {state.error && (
        <div id="entry-error" role="alert" className="rounded-lg border border-error bg-[#fdecea] p-4 text-error">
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
      <Fields key={JSON.stringify(values)} t={t} locale={locale} kind={kind} listings={listings} rules={rules} values={values} errors={errors} />
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Link href="/admin/reservations" className="inline-flex h-12 items-center justify-center rounded-sm px-6 font-semibold underline underline-offset-2">
          {t.entry.cancel}
        </Link>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? t.entry.saving : t.entry.submit[kind]}
        </Button>
      </div>
    </form>
  );
}

function Fields({
  kind,
  listings,
  rules,
  values,
  errors,
  t,
  locale,
}: {
  kind: EntryKind;
  listings: EntryListing[];
  rules: PricingRule[];
  values: EntryValues;
  errors: EntryFieldErrors;
  t: EntryTexts;
  locale: StaffLocale;
}) {
  const e = t.entry;
  const price = (cents: number) => priceText(cents, locale);
  const v = (k: EntryFieldName) => values[k] ?? "";
  const [listingId, setListingId] = useState(v("listingId"));
  const [checkIn, setCheckIn] = useState(v("checkIn"));
  const [checkOut, setCheckOut] = useState(v("checkOut"));
  const [nightly, setNightly] = useState(v("nightly"));
  const [cleaning, setCleaning] = useState(v("cleaning"));
  const listing = listings.find((l) => l.id === listingId);
  const from = parseDay(checkIn);
  const to = parseDay(checkOut);
  const nights = from && to && to > from ? daysBetween(from, to) : 0;

  return (
    <div className="space-y-6">
      <Section title={kind === "blocage" ? e.blockedSection : e.staySection}>
        <Field name="listingId" label={e.property} error={errors.listingId} className="sm:col-span-2">
          {(p) => (
            <select {...p} name="listingId" required value={listingId} onChange={(e) => setListingId(e.target.value)} className={input}>
              <option value="">Choisir…</option>
              {listings.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title} — {l.address}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field name="checkIn" label={e.checkIn} error={errors.checkIn}>
          {(p) => <input {...p} type="date" name="checkIn" required value={checkIn} onChange={(e) => setCheckIn(e.target.value)} className={input} />}
        </Field>
        <Field name="checkOut" label={e.checkOut} error={errors.checkOut} hint={nights > 0 ? plural(t.nights, nights, locale) : undefined}>
          {(p) => <input {...p} type="date" name="checkOut" required value={checkOut} min={checkIn || undefined} onChange={(e) => setCheckOut(e.target.value)} className={input} />}
        </Field>
        {listing && kind !== "blocage" && (
          <p className="text-caption text-ink-muted sm:col-span-2" data-testid="listing-rules">
            {fill(e.rules, {
              guests: plural(t.guests, listing.maxGuests, locale),
              nights: plural(t.nights, listing.minNights, locale),
              price: price(listing.priceCents),
              cleaning: price(listing.cleaningFeeCents),
            })}
          </p>
        )}
      </Section>

      {kind === "plateforme" && (
        <Section title={e.platform} intro={e.platformIntro}>
          <Field name="source" label={e.platform} error={errors.source}>
            {(p) => (
              <select {...p} name="source" required defaultValue={v("source")} className={input}>
                <option value="">Choisir…</option>
                {PLATFORM_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {t.source[s]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field name="externalRef" label={e.platformRef} error={errors.externalRef}>
            {(p) => <input {...p} name="externalRef" required maxLength={ENTRY_LIMITS.externalRef} defaultValue={v("externalRef")} autoComplete="off" className={input} />}
          </Field>
        </Section>
      )}

      {kind !== "blocage" && (
        <Section title={e.guest} intro={kind === "directe" ? e.guestIntroDirect : e.guestIntroPlatform}>
          <Field name="guestName" label={e.guestName} error={errors.guestName} className="sm:col-span-2">
            {(p) => <input {...p} name="guestName" required={kind === "directe"} maxLength={ENTRY_LIMITS.name} defaultValue={v("guestName")} autoComplete="off" className={input} />}
          </Field>
          <Field name="guestPhone" label={e.phone} hint={e.phoneHint} error={errors.guestPhone}>
            {(p) => <input {...p} type="tel" name="guestPhone" maxLength={ENTRY_LIMITS.phone} defaultValue={v("guestPhone")} autoComplete="off" className={input} />}
          </Field>
          <Field name="guestEmail" label={e.email} error={errors.guestEmail}>
            {(p) => <input {...p} type="email" name="guestEmail" maxLength={ENTRY_LIMITS.email} defaultValue={v("guestEmail")} autoComplete="off" className={input} />}
          </Field>
          <div className="grid grid-cols-2 gap-4 sm:col-span-2 sm:grid-cols-4">
            <Field name="adults" label={e.adults} error={errors.adults}>
              {(p) => <input {...p} name="adults" inputMode="numeric" required defaultValue={v("adults") || "1"} className={input} />}
            </Field>
            <Field name="children" label={e.children} error={errors.children}>
              {(p) => <input {...p} name="children" inputMode="numeric" defaultValue={v("children") || "0"} className={input} />}
            </Field>
            <Field name="infants" label={e.infants} error={errors.infants}>
              {(p) => <input {...p} name="infants" inputMode="numeric" defaultValue={v("infants") || "0"} className={input} />}
            </Field>
            <Field name="pets" label={e.pets} error={errors.pets}>
              {(p) => <input {...p} name="pets" inputMode="numeric" defaultValue={v("pets") || "0"} className={input} />}
            </Field>
          </div>
          {kind === "directe" && (
            <Field name="channel" label={e.receivedBy} error={errors.channel}>
              {(p) => (
                <select {...p} name="channel" required defaultValue={v("channel") || "PHONE"} className={input}>
                  {CHANNELS.map((c) => (
                    <option key={c} value={c}>
                      {t.channel[c]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
        </Section>
      )}

      {kind === "directe" && (
        <Section title={e.price} intro={e.priceIntro}>
          <Field name="nightly" label={e.nightly} error={errors.nightly}>
            {(p) => (
              <input
                {...p}
                name="nightly"
                inputMode="decimal"
                placeholder={listing ? centimesToDirhams(listing.priceCents) : undefined}
                value={nightly}
                onChange={(e) => setNightly(e.target.value)}
                className={input}
              />
            )}
          </Field>
          <Field name="cleaning" label={e.cleaning} error={errors.cleaning}>
            {(p) => (
              <input
                {...p}
                name="cleaning"
                inputMode="decimal"
                placeholder={listing ? centimesToDirhams(listing.cleaningFeeCents) : undefined}
                value={cleaning}
                onChange={(e) => setCleaning(e.target.value)}
                className={input}
              />
            )}
          </Field>
          <DirectPreview t={t} locale={locale} listing={listing} rules={rules} checkIn={from ? checkIn : ""} checkOut={to ? checkOut : ""} nights={nights} nightly={nightly} cleaning={cleaning} />
          <label className="flex items-start gap-3 sm:col-span-2">
            <input type="checkbox" name="allowShortStay" defaultChecked={v("allowShortStay") === "on"} className="mt-1 size-4 accent-brand" />
            <span>
              {e.shortStay}
              <span className="block text-caption text-ink-muted">{e.shortStayHint}</span>
            </span>
          </label>
        </Section>
      )}

      {kind === "plateforme" && (
        <Section title={e.amount} intro={e.amountIntro}>
          <Field name="total" label={e.total} error={errors.total}>
            {(p) => <input {...p} name="total" inputMode="decimal" defaultValue={v("total")} className={input} />}
          </Field>
          <Field name="cleaning" label={e.cleaningPart} error={errors.cleaning}>
            {(p) => <input {...p} name="cleaning" inputMode="decimal" defaultValue={v("cleaning")} className={input} />}
          </Field>
        </Section>
      )}

      <Section title={kind === "blocage" ? e.reason : e.note} intro={kind === "blocage" ? e.reasonIntro : e.noteIntro}>
        <Field name="note" label={kind === "blocage" ? e.reasonLabel : e.noteLabel} error={errors.note} className="sm:col-span-2">
          {(p) => <textarea {...p} name="note" rows={3} required={kind === "blocage"} maxLength={ENTRY_LIMITS.note} defaultValue={v("note")} className={area} />}
        </Field>
      </Section>
    </div>
  );
}

/** The price as the server will compute it, or what is missing to compute it. */
function DirectPreview({
  listing,
  rules,
  checkIn,
  checkOut,
  nights,
  nightly,
  cleaning,
  t,
  locale,
}: {
  t: EntryTexts;
  locale: StaffLocale;
  listing?: EntryListing;
  rules: PricingRule[];
  checkIn: string;
  checkOut: string;
  nights: number;
  nightly: string;
  cleaning: string;
}) {
  const e = t.entry;
  const price = (cents: number) => priceText(cents, locale);
  const n2 = (n: number) => plural(t.nights, n, locale);
  if (!listing || nights === 0) {
    return <p className="text-ink-muted sm:col-span-2">{e.choosePreview}</p>;
  }
  const n = nightly.trim() === "" ? null : dirhamsToCentimes(nightly);
  const c = cleaning.trim() === "" ? null : dirhamsToCentimes(cleaning);
  if ((nightly.trim() !== "" && n === null) || (cleaning.trim() !== "" && c === null)) {
    return <p className="text-error sm:col-span-2">{e.badAmount}</p>;
  }
  const a = directAmounts(listing, checkIn, checkOut, rules, { nightlyCents: n, cleaningFeeCents: c });
  const named = [...new Set(a.nightly.flatMap((x) => (x.rule ? [x.rule.name] : [])))];
  return (
    <div className="rounded-sm bg-surface-2 p-3 sm:col-span-2" aria-live="polite" data-testid="price-preview">
      <p>
        {a.uniform ? fill(e.uniform, { nights: n2(nights), price: price(a.nightlyCents) }) : fill(e.mixed, { nights: n2(nights), stay: price(a.stayCents), price: price(a.nightlyCents) })}
        {fill(e.plusCleaning, { price: price(a.cleaningFeeCents) })}
        <strong data-testid="price-total">{price(a.totalCents)}</strong>
      </p>
      {named.length > 0 && <p className="mt-1 text-caption text-ink-muted">{fill(e.seasonal, { names: named.join(", ") })}</p>}
      {nights < a.minNights && (
        <p className="mt-1 font-medium text-error">
          {fill(e.tooShort, { nights: n2(a.minNights), atDates: a.minNights > listing.minNights ? e.atDates : "" })}
        </p>
      )}
    </div>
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

function Field({
  name,
  label,
  hint,
  error,
  className,
  children,
}: {
  name: string;
  label: string;
  hint?: string;
  error?: string;
  className?: string;
  children: (props: FieldProps) => ReactNode;
}) {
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
