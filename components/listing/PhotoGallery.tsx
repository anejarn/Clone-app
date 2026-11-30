"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Image from "next/image";
import { useRef, useState, type ReactNode } from "react";
import { useSiteI18n } from "@/components/i18n/SiteI18n";
import { cn } from "@/lib/cn";

/**
 * The listing page's photos: a strip that scrolls (swipe, trackpad, keyboard once focused, or the two buttons), one
 * large photo and the start of the next on a phone, two and a half on a wide screen. A counter says where one is.
 */
export function PhotoGallery({ photos, title }: { photos: { url: string; alt: string | null }[]; title: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const { t, fill, dir } = useSiteI18n();
  // Right to left, the strip starts at 0 and scrolls towards negative offsets.
  const sign = dir === "rtl" ? -1 : 1;
  if (photos.length === 0) return <div className="aspect-[16/9] rounded-lg bg-line-soft" aria-hidden />;

  const step = (delta: number) => {
    const el = ref.current;
    const slide = el?.firstElementChild as HTMLElement | null;
    if (el && slide) el.scrollBy({ left: sign * delta * (slide.offsetWidth + 12), behavior: "smooth" });
  };
  const onScroll = () => {
    const el = ref.current;
    const slide = el?.firstElementChild as HTMLElement | null;
    if (el && slide) setIndex(Math.min(photos.length - 1, Math.round(Math.abs(el.scrollLeft) / (slide.offsetWidth + 12))));
  };

  return (
    <div className="relative">
      <div
        ref={ref}
        tabIndex={0}
        role="region"
        aria-label={fill(t.gallery.label, { title })}
        onScroll={onScroll}
        data-testid="photo-gallery"
        className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        {photos.map((p, i) => (
          <div key={p.url} className="relative aspect-[4/3] w-[86%] shrink-0 snap-start overflow-hidden rounded-lg bg-line-soft sm:w-[60%] lg:w-[42%]">
            <Image
              src={p.url}
              alt={p.alt || fill(t.gallery.photoAlt, { title, n: i + 1, total: photos.length })}
              fill
              sizes="(max-width: 639px) 86vw, (max-width: 1023px) 60vw, 560px"
              loading={i < 2 ? "eager" : "lazy"}
              fetchPriority={i === 0 ? "high" : undefined}
              className="object-cover"
            />
          </div>
        ))}
      </div>
      {photos.length > 1 && (
        <div className="mt-3 flex items-center justify-between">
          <p className="text-caption text-ink-muted" aria-live="polite">
            {fill(t.gallery.counter, { n: index + 1, total: photos.length })}
          </p>
          <div className="flex gap-2">
            <StepButton label={t.card.previousPhoto} disabled={index === 0} onClick={() => step(-1)}>
              <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
            </StepButton>
            <StepButton label={t.card.nextPhoto} disabled={index >= photos.length - 1} onClick={() => step(1)}>
              <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </StepButton>
          </div>
        </div>
      )}
    </div>
  );
}

function StepButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "grid size-11 place-items-center rounded-full border border-line bg-surface hover:border-ink disabled:cursor-not-allowed disabled:opacity-40",
      )}
    >
      {children}
    </button>
  );
}
