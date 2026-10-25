"use client";

import { Star } from "lucide-react";
import { useActionState, useState } from "react";
import { submitGuideReviewAction, type GuestReviewState } from "@/app/guide/[token]/actions";
import type { GuestLocale } from "@/lib/i18n/locales";
import type { GuestMessages } from "@/lib/i18n/messages";

/**
 * The guest's review in the welcome guide after the departure (Lot 9b): five stars as radio buttons (keyboard and
 * screen readers: one group, one choice), an optional comment. The server checks everything again.
 */

type M = GuestMessages["review"];
const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (s, k: string) => (k in v ? String(v[k]) : s));

export function ReviewForm({ token, locale, m }: { token: string; locale: GuestLocale; m: M }) {
  const [state, action, pending] = useActionState<GuestReviewState, FormData>(submitGuideReviewAction.bind(null, token), {});
  const [rating, setRating] = useState(Number(state.values?.rating) || 0);
  const e = state.fieldErrors ?? {};
  if (state.ok) {
    return (
      <p role="status" className="rounded-md bg-brand-tint p-4 font-semibold text-brand-deep" data-testid="review-sent">
        {state.message}
      </p>
    );
  }
  return (
    <form action={action} noValidate className="space-y-4" data-testid="review-form">
      <input type="hidden" name="lang" value={locale} />
      {state.error && (
        <p role="alert" className="rounded-sm border border-error bg-[#fdecea] p-3 text-error">
          {state.error}
        </p>
      )}
      <fieldset aria-describedby={e.rating ? "review-rating-error" : undefined}>
        <legend className="mb-2 text-caption font-semibold">{m.rating}</legend>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="cursor-pointer" title={m.ratingNames[`r${n}` as keyof M["ratingNames"]]}>
              <input type="radio" name="rating" value={n} checked={rating === n} onChange={() => setRating(n)} className="peer sr-only" />
              <span className="grid size-11 place-items-center rounded-sm peer-focus-visible:ring-2 peer-focus-visible:ring-ink">
                <Star className={`size-8 ${n <= rating ? "fill-[#f5a623] text-[#c27c0e]" : "text-ink-faint"}`} aria-hidden="true" />
              </span>
              <span className="sr-only">
                {fill(m.stars, { n })} — {m.ratingNames[`r${n}` as keyof M["ratingNames"]]}
              </span>
            </label>
          ))}
        </div>
        {rating > 0 && <p className="mt-1 text-caption text-ink-muted">{m.ratingNames[`r${rating}` as keyof M["ratingNames"]]}</p>}
        {e.rating && (
          <p id="review-rating-error" className="mt-1 text-caption text-error">
            {e.rating}
          </p>
        )}
      </fieldset>
      <div>
        <label htmlFor="review-comment" className="mb-1 block text-caption font-semibold">
          {m.comment}
        </label>
        <textarea
          id="review-comment"
          name="comment"
          rows={4}
          maxLength={2000}
          defaultValue={state.values?.comment ?? ""}
          aria-invalid={e.comment ? true : undefined}
          aria-describedby="review-comment-hint"
          className="min-h-24 w-full rounded-sm border border-ink-faint bg-white px-3 py-2 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink aria-[invalid=true]:border-error"
        />
        <p id="review-comment-hint" className={`mt-1 text-caption ${e.comment ? "text-error" : "text-ink-muted"}`}>
          {e.comment ?? m.commentHint}
        </p>
      </div>
      <p className="text-caption text-ink-muted">{m.notice}</p>
      <button type="submit" disabled={pending} className="inline-flex h-11 items-center rounded-sm bg-brand px-5 font-semibold text-white hover:bg-brand-strong disabled:opacity-60">
        {m.submit}
      </button>
    </form>
  );
}
