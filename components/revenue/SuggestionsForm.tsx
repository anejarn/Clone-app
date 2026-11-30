"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/Button";
import type { FormState } from "@/lib/quality/form-state";
import type { StaffLocale, StaffMessages } from "@/lib/i18n/staff";
import { fill, isolate, madText, plural, staffIntl } from "@/lib/i18n/staff/text";
import { changeBps, type Reason } from "@/lib/revenue/rules";

export interface SuggestionView {
  id: string;
  night: string;
  currentCents: number;
  suggestedCents: number;
  currentMinNights: number;
  suggestedMinNights: number | null;
  reasons: Reason[];
}

const WEEKDAY = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const day = (iso: string, locale: StaffLocale) =>
  `${locale === "fr" ? WEEKDAY[new Date(`${iso}T00:00:00Z`).getUTCDay()] : new Intl.DateTimeFormat(staffIntl(locale), { weekday: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`))} ${isolate(`${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`, locale)}`;
const pct = (bps: number, locale: StaffLocale) =>
  isolate(`${bps > 0 ? "+" : bps < 0 ? "−" : ""}${Math.abs(bps / 100).toLocaleString(locale === "en" ? "en-GB" : "fr-FR", { maximumFractionDigits: 1 })}${locale === "en" ? "" : " "}%`, locale);

/**
 * The suggestions to validate of a home (Lot 12): per night the live price, the suggested one, the change and the
 * reasons; tick some and « Accepter » or « Refuser » them, or « Tout accepter ». The pressed button is the decision.
 */
export function SuggestionsForm({
  action,
  rows,
  t,
  nights,
  locale,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  rows: SuggestionView[];
  t: StaffMessages["revenue"]["suggestions"];
  nights: { one: string; other: string };
  locale: StaffLocale;
}) {
  const formatMad = (c: number) => madText(c, locale);
  const [state, run, pending] = useActionState<FormState, FormData>(action, {});
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const all = rows.length > 0 && checked.size === rows.length;
  const toggle = (id: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <form action={run} className="space-y-3" data-testid="suggestions-form" aria-label={t.label}>
      {state.error && (
        <p role="alert" className="rounded-sm border border-error bg-[#fdecea] p-3 text-error">
          {state.error}
        </p>
      )}
      {state.message && (
        <p role="status" className="rounded-sm bg-brand-tint p-3 font-medium text-brand-deep">
          {state.message}
        </p>
      )}
      {rows.length === 0 ? (
        <p className="text-ink-muted" data-testid="no-suggestion">
          {t.none}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" name="decision" value="accept" disabled={pending || checked.size === 0}>
              {fill(t.acceptSelected, { n: checked.size })}
            </Button>
            <Button type="submit" size="sm" variant="outline" name="decision" value="reject" disabled={pending || checked.size === 0}>
              {t.rejectSelected}
            </Button>
            <Button type="submit" size="sm" variant="dark" name="decision" value="accept-all" disabled={pending}>
              {fill(t.acceptAll, { n: rows.length })}
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-body" data-testid="suggestions">
              <thead>
                <tr className="border-b border-line text-start text-caption text-ink-muted">
                  <th className="py-2 pe-2">
                    <input type="checkbox" aria-label={t.selectAll} checked={all} onChange={() => setChecked(all ? new Set() : new Set(rows.map((r) => r.id)))} className="size-5" />
                  </th>
                  <th className="py-2 pe-3 text-start font-medium">{t.night}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t.current}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t.suggested}</th>
                  <th className="py-2 text-start font-medium">{t.reasons}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const d = changeBps(r.currentCents, r.suggestedCents);
                  return (
                    <tr key={r.id} className="border-b border-line align-top last:border-0" data-testid="suggestion" data-night={r.night}>
                      <td className="py-2 pe-2">
                        <input type="checkbox" name="ids" value={r.id} checked={checked.has(r.id)} onChange={() => toggle(r.id)} aria-label={fill(t.select, { night: day(r.night, locale) })} className="size-5" />
                      </td>
                      <td className="whitespace-nowrap py-2 pe-3">{day(r.night, locale)}</td>
                      <td className="whitespace-nowrap py-2 pe-3">
                        {formatMad(r.currentCents)}
                        {r.suggestedMinNights !== null && <span className="block text-caption text-ink-muted">{fill(t.min, { nights: plural(nights, r.currentMinNights, locale) })}</span>}
                      </td>
                      <td className="whitespace-nowrap py-2 pe-3 font-semibold" data-testid="suggested">
                        {formatMad(r.suggestedCents)} <span className={d < 0 ? "text-error" : "text-brand-deep"}>{d !== 0 && pct(d, locale)}</span>
                        {r.suggestedMinNights !== null && <span className="block text-caption font-normal">{fill(t.min, { nights: plural(nights, r.suggestedMinNights, locale) })}</span>}
                      </td>
                      <td className="py-2">
                        <ul className="space-y-0.5 text-caption">
                          {r.reasons.length ? r.reasons.map((x, i) => <li key={i}>{x.label}</li>) : <li className="text-ink-muted">{t.backToRules}</li>}
                        </ul>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </form>
  );
}
