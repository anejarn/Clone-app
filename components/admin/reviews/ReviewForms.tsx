"use client";

import { Sparkles, Star, Trash2 } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { addPlatformReviewAction, deleteReviewAction, draftReviewReplyAction, replyReviewAction, type ReviewFormState } from "@/app/admin/avis/actions";
import { Feedback } from "@/components/admin/guide/GuideForms";
import { REVIEW_LIMITS } from "@/lib/reviews/form";
import { TYPED_REVIEW_SOURCES } from "@/lib/reviews/labels";
import type { StaffMessages } from "@/lib/i18n/staff";
import { fill, plural } from "@/lib/i18n/staff/text";
import { renderReply, templatesFor } from "@/lib/reviews/replies";

/**
 * Avis (Lot 9b): typing a platform's review, replying from a template. The server actions check everything again.
 * Texts in the member's language, from the page (lib/i18n/staff `reviews.forms`).
 */
type T = StaffMessages["reviews"]["forms"];

const input = "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink aria-[invalid=true]:border-error";
const area = "min-h-24 w-full rounded-sm border border-ink-faint bg-white px-3 py-2 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink";

export function Stars({ rating, label = `${rating} sur 5` }: { rating: number; label?: string }) {
  return (
    <span className="inline-flex gap-0.5" aria-label={label} role="img">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={`size-4 ${n <= rating ? "fill-[#f5a623] text-[#c27c0e]" : "text-ink-faint"}`} aria-hidden="true" />
      ))}
    </span>
  );
}

export function PlatformReviewForm({ listings, today, t, sources }: { listings: { id: string; title: string }[]; today: string; t: T; sources: StaffMessages["reviews"]["source"] }) {
  const [state, action, pending] = useActionState<ReviewFormState, FormData>(addPlatformReviewAction, {});
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form key={state.saved ?? 0} action={action} noValidate className="space-y-4 rounded-lg border border-line bg-white p-4 md:p-6" data-testid="platform-review-form">
      <Feedback state={state} />
      <div className="grid gap-4 md:grid-cols-3">
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{t.platform}</span>
          <select name="source" defaultValue={v.source ?? "AIRBNB"} className={input} aria-invalid={e.source ? true : undefined}>
            {TYPED_REVIEW_SOURCES.map((s) => (
              <option key={s} value={s}>
                {sources[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="block md:col-span-2">
          <span className="mb-1 block text-micro font-medium">{t.listing}</span>
          <select name="listingId" defaultValue={v.listingId ?? listings[0]?.id ?? ""} className={input} aria-invalid={e.listingId ? true : undefined}>
            {listings.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{t.rating}</span>
          <select name="rating" defaultValue={v.rating ?? "5"} className={input} aria-invalid={e.rating ? true : undefined}>
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {plural(t.starsOption, n)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{t.date}</span>
          <input type="date" name="date" max={today} defaultValue={v.date ?? today} className={input} aria-invalid={e.date ? true : undefined} />
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{t.language}</span>
          <select name="locale" defaultValue={v.locale ?? ""} className={input}>
            <option value="">{t.unspecified}</option>
            <option value="fr">{t.fr}</option>
            <option value="es">{t.es}</option>
            <option value="en">{t.en}</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{t.reviewer}</span>
          <input name="reviewerName" maxLength={REVIEW_LIMITS.reviewerName} defaultValue={v.reviewerName ?? ""} className={input} aria-invalid={e.reviewerName ? true : undefined} />
        </label>
        <label className="block md:col-span-2">
          <span className="mb-1 block text-micro font-medium">{t.platformRef}</span>
          <input name="platformRef" maxLength={REVIEW_LIMITS.platformRef} defaultValue={v.platformRef ?? ""} className={input} aria-invalid={e.platformRef ? true : undefined} />
        </label>
      </div>
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{t.body}</span>
        <textarea name="body" rows={4} maxLength={REVIEW_LIMITS.body} defaultValue={v.body ?? ""} className={area} />
      </label>
      <button type="submit" disabled={pending} className="inline-flex h-11 items-center rounded-sm bg-brand px-5 font-semibold text-white hover:bg-brand-strong disabled:opacity-60">
        {t.save}
      </button>
    </form>
  );
}

export function ReplyForm({
  reviewId,
  rating,
  locale,
  reply,
  values,
  ai,
  aiNotConfigured,
  t,
  templateLabels,
  editLabel,
}: {
  reviewId: string;
  rating: number;
  locale: string | null;
  reply: string | null;
  values: { prenom: string | null; logement: string; organisation: string };
  /** Lot 13: null = the AI draft is offered; otherwise why not. */
  ai: string | null;
  aiNotConfigured: boolean;
  t: T;
  templateLabels: Record<string, string>;
  editLabel: string;
}) {
  const [state, action, pending] = useActionState<ReviewFormState, FormData>(replyReviewAction.bind(null, reviewId), {});
  const [text, setText] = useState(state.values?.reply ?? reply ?? "");
  const [drafting, startDraft] = useTransition();
  const [aiError, setAiError] = useState<string | null>(null);
  const templates = templatesFor(rating);
  return (
    <form action={action} className="space-y-2" data-testid="reply-form">
      <Feedback state={state} />
      <div className="flex flex-wrap items-end gap-2">
        <label className="block min-w-56 flex-1">
          <span className="mb-1 block text-micro font-medium">{t.template}</span>
          <select
            className={input}
            defaultValue=""
            onChange={(ev) => {
              const tpl = templates.find((x) => x.id === ev.target.value);
              if (tpl) setText(renderReply(tpl, locale, values));
            }}
            data-testid="reply-template"
          >
            <option value="">{t.chooseTemplate}</option>
            {templates.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {templateLabels[tpl.id] ?? tpl.label}
              </option>
            ))}
          </select>
        </label>
        {ai === null ? (
          <button
            type="button"
            disabled={drafting}
            onClick={() =>
              startDraft(async () => {
                setAiError(null);
                const r = await draftReviewReplyAction(reviewId);
                if (r.reply) setText(r.reply);
                else setAiError(r.error ?? t.aiImpossible);
              })
            }
            className="inline-flex h-11 items-center gap-2 rounded-sm border border-ink px-4 font-semibold disabled:opacity-60"
            data-testid="reply-ai"
          >
            <Sparkles className="size-4" aria-hidden="true" />
            {drafting ? t.drafting : t.aiDraft}
          </button>
        ) : (
          <button type="button" disabled title={ai} className="inline-flex h-11 items-center gap-2 rounded-sm border border-line px-4 font-semibold text-ink-muted" data-testid="reply-ai-disabled">
            <Sparkles className="size-4" aria-hidden="true" />
            {fill(t.aiDisabled, { why: aiNotConfigured ? t.notConfigured : t.disabled })}
          </button>
        )}
      </div>
      {aiError && (
        <p role="alert" className="text-caption text-error">
          {aiError}
        </p>
      )}
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{t.replyLabel}</span>
        <textarea name="reply" rows={4} maxLength={REVIEW_LIMITS.reply} value={text} onChange={(ev) => setText(ev.target.value)} className={area} />
      </label>
      <button type="submit" disabled={pending} className="inline-flex h-10 items-center rounded-sm bg-brand px-4 font-semibold text-white hover:bg-brand-strong disabled:opacity-60">
        {reply ? editLabel : t.saveReply}
      </button>
    </form>
  );
}

export function DeleteReviewButton({ reviewId, t }: { reviewId: string; t: T }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!window.confirm(t.confirmDelete)) return;
          start(async () => setMsg((await deleteReviewAction(reviewId)).error ?? null));
        }}
        className="inline-flex h-10 items-center gap-2 rounded-sm border border-line px-3 text-caption font-semibold text-error hover:bg-surface-2"
      >
        <Trash2 className="size-4" aria-hidden="true" />
        {t.delete}
      </button>
      {msg && (
        <span role="alert" className="ms-2 text-caption text-error">
          {msg}
        </span>
      )}
    </span>
  );
}
