"use client";

import { Minus, Plus } from "lucide-react";
import { useSiteI18n } from "@/components/i18n/SiteI18n";
import { MAX_GUESTS, type GuestCounts } from "@/lib/search/params";

const ROWS: { key: keyof GuestCounts; hint: "adultsHint" | "childrenHint" | "infantsHint" | "petsHint"; max: number }[] = [
  { key: "adults", hint: "adultsHint", max: 16 },
  { key: "children", hint: "childrenHint", max: 15 },
  { key: "infants", hint: "infantsHint", max: 5 },
  { key: "pets", hint: "petsHint", max: 5 },
];

/** Applies the stepper rules: guests (adults + children) ≤ MAX_GUESTS, and anyone else implies an adult. */
export function stepGuests(g: GuestCounts, key: keyof GuestCounts, delta: 1 | -1): GuestCounts {
  const next = { ...g, [key]: Math.max(0, g[key] + delta) };
  if (next.adults + next.children > MAX_GUESTS) return g;
  if (key !== "adults" && delta > 0 && next.adults === 0) next.adults = 1;
  return next;
}

export function minFor(g: GuestCounts, key: keyof GuestCounts): number {
  return key === "adults" && g.children + g.infants + g.pets > 0 ? 1 : 0;
}

export function GuestsPicker({ value, onChange }: { value: GuestCounts; onChange: (g: GuestCounts) => void }) {
  // A full party disables "+" for adults and children instead of letting it ignore clicks (diff search-39).
  const full = value.adults + value.children >= MAX_GUESTS;
  const { t, fill, locale } = useSiteI18n();
  const s = t.search;
  return (
    <div className="divide-y divide-line">
      {ROWS.map(({ key, hint: hintKey, max }) => {
        const label = s[key];
        const hint = s[hintKey];
        // « Diminuer adultes »: lower case inside the sentence, except where nouns keep their capital (German).
        const inSentence = locale === "de" ? label : label.toLocaleLowerCase(locale);
        const n = value[key];
        const atMax = n >= max || ((key === "adults" || key === "children") && full);
        return (
          <div key={key} className="flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0">
            <div>
              <p className="text-body-l font-medium">{label}</p>
              <p className="text-ink-muted">{hint}</p>
            </div>
            <div className="flex items-center gap-4">
              <Stepper label={fill(s.decrease, { label: inSentence })} disabled={n <= minFor(value, key)} onClick={() => onChange(stepGuests(value, key, -1))}>
                <Minus className="size-3.5" strokeWidth={2.5} />
              </Stepper>
              <span className="w-4 text-center text-body-l tabular-nums" aria-live="polite">
                {n}
              </span>
              <Stepper label={fill(s.increase, { label: inSentence })} disabled={atMax} onClick={() => onChange(stepGuests(value, key, 1))}>
                <Plus className="size-3.5" strokeWidth={2.5} />
              </Stepper>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Stepper({ label, children, ...props }: React.ComponentProps<"button"> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      className="grid size-8 place-items-center rounded-full border border-ink-faint text-ink-muted hover:border-ink hover:text-ink disabled:cursor-not-allowed disabled:border-line-soft disabled:text-line"
      {...props}
    >
      {children}
    </button>
  );
}
