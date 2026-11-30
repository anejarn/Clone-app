"use client";

import { ArrowLeft, ArrowRight, ImagePlus, Star, Trash2 } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { deletePhotoAction, movePhotoAction, uploadPhotoAction } from "@/app/admin/biens/actions";
import { MAX_PHOTO_BYTES, MAX_PHOTOS_PER_LISTING } from "@/lib/storage/images";
import type { StaffMessages } from "@/lib/i18n/staff";
import { fill } from "@/lib/i18n/staff/text";

export interface PhotoItem {
  id: string;
  url: string;
  alt: string;
}

const ACCEPT = ["image/jpeg", "image/png", "image/webp"];
const iconBtn =
  "inline-grid size-9 place-items-center rounded-full border border-line bg-white text-ink hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40";

/**
 * Photos of a listing: upload (several files, sent one by one), order, cover (the first photo) and deletion.
 * The server checks each file's real type and size again (lib/storage/images.ts).
 */
/** `t`: the texts in the member's language (lib/i18n/staff `listings.photos`), passed by the page. */
export function PhotoManager({ listingId, photos, t }: { listingId: string; photos: PhotoItem[]; t: StaffMessages["listings"]["photos"] }) {
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<string[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  function run(fn: () => Promise<{ error?: string }>) {
    setErrors([]);
    start(async () => {
      const r = await fn();
      if (r.error) setErrors([r.error]);
    });
  }

  function upload(files: File[]) {
    setErrors([]);
    start(async () => {
      const problems: string[] = [];
      for (const [i, file] of files.entries()) {
        setProgress(fill(t.sending, { i: i + 1, count: files.length }));
        if (!ACCEPT.includes(file.type)) {
          problems.push(fill(t.badType, { name: file.name }));
          continue;
        }
        if (file.size > MAX_PHOTO_BYTES) {
          problems.push(fill(t.tooBig, { name: file.name, max: MAX_PHOTO_BYTES / 1024 / 1024 }));
          continue;
        }
        const form = new FormData();
        form.set("photo", file);
        const r = await uploadPhotoAction(listingId, form);
        if (r.error) problems.push(fill(t.failed, { name: file.name, error: r.error }));
      }
      setProgress(null);
      setErrors(problems);
      if (fileInput.current) fileInput.current.value = "";
    });
  }

  return (
    <section aria-labelledby="photos-title" className="rounded-lg border border-line bg-white p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="photos-title" className="text-title-s font-semibold">
          {t.title} <bdi dir="ltr" className="font-normal text-ink-muted">({photos.length}/{MAX_PHOTOS_PER_LISTING})</bdi>
        </h2>
        <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-sm bg-brand px-4 font-semibold text-white hover:bg-brand-strong has-[:disabled]:cursor-not-allowed has-[:disabled]:bg-line has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink">
          <ImagePlus className="size-4" aria-hidden="true" />
          {t.add}
          <input
            ref={fileInput}
            type="file"
            accept={ACCEPT.join(",")}
            multiple
            disabled={pending || photos.length >= MAX_PHOTOS_PER_LISTING}
            className="sr-only"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              if (files.length) upload(files);
            }}
          />
        </label>
      </div>
      <p className="mt-1 text-caption text-ink-muted">{t.help}</p>

      <div aria-live="polite" className="mt-2">
        {progress && <p>{progress}</p>}
        {errors.length > 0 && (
          <ul role="alert" className="space-y-1 text-error">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
      </div>

      {photos.length === 0 ? (
        <p className="mt-4 rounded-sm border border-dashed border-sep p-6 text-center text-ink-muted">{t.none}</p>
      ) : (
        <ol className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" data-testid="photos">
          {photos.map((p, i) => (
            <li key={p.id} className="overflow-hidden rounded-md border border-line">
              <div className="relative aspect-[4/3] bg-surface-3">
                {/* Plain <img>: drafts' photos are staff-only (app/media), which the image optimizer can't fetch. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={p.alt || fill(t.photo, { n: i + 1 })} className="size-full object-cover" loading="lazy" />
                {i === 0 && (
                  <span className="absolute start-2 top-2 rounded-pill bg-white px-2 py-0.5 text-micro font-semibold shadow-e1">{t.cover}</span>
                )}
              </div>
              <div className="flex items-center justify-between gap-1 p-2">
                <div className="flex gap-1">
                  <button type="button" className={iconBtn} disabled={pending || i === 0} aria-label={fill(t.before, { n: i + 1 })} onClick={() => run(() => movePhotoAction(listingId, p.id, "up"))}>
                    <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={iconBtn}
                    disabled={pending || i === photos.length - 1}
                    aria-label={fill(t.after, { n: i + 1 })}
                    onClick={() => run(() => movePhotoAction(listingId, p.id, "down"))}
                  >
                    <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
                  </button>
                  <button type="button" className={iconBtn} disabled={pending || i === 0} aria-label={fill(t.makeCover, { n: i + 1 })} onClick={() => run(() => movePhotoAction(listingId, p.id, "cover"))}>
                    <Star className="size-4" aria-hidden="true" />
                  </button>
                </div>
                <button
                  type="button"
                  className={`${iconBtn} text-error`}
                  disabled={pending}
                  aria-label={fill(t.delete, { n: i + 1 })}
                  onClick={() => {
                    if (confirm(t.confirmDelete)) run(() => deletePhotoAction(listingId, p.id));
                  }}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
