"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Image from "next/image";
import { LocaleLink as Link, useSiteI18n } from "@/components/i18n/SiteI18n";
import { useRef, useState } from "react";
import { cn } from "@/lib/cn";

const MAX_DOTS = 5;

/**
 * Swipeable photo strip: native scroll-snap on touch, arrow buttons for mouse and keyboard.
 * Each slide links to `href` itself so the strip stays swipeable above the card's link overlay.
 * The arrows and dots sit inside the scroller (so keyboard users can reach a scrollable region) but are
 * positioned against the outer wrapper, so they don't scroll with the photos.
 *
 * Only the first photo is loaded with the page: the others are rendered once the visitor reaches for the strip
 * (pointer over it, a touch, a scroll or the keyboard), so that on a phone in 4G the cards' other photos don't take
 * the bandwidth of the first ones (docs/PERFORMANCE.md). The slides are always there: the strip scrolls the same.
 */
export function ImageCarousel({
  photos,
  href,
  sizes,
  loadingHint,
}: {
  photos: string[];
  href: string;
  sizes: string;
  /** "eager": above the fold. "lcp": also fetched first (one per page). Default: lazy. */
  loadingHint?: "eager" | "lcp";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [armed, setArmed] = useState(false);
  const arm = () => setArmed(true);
  const { t, dir } = useSiteI18n();
  // Right to left, the strip starts at 0 and scrolls towards negative offsets.
  const sign = dir === "rtl" ? -1 : 1;
  const go = (delta: number) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: sign * delta * el.clientWidth, behavior: "smooth" });
  };

  return (
    <div className="group/photos relative z-[1] h-full w-full" onPointerEnter={arm} onTouchStart={arm} onFocus={arm}>
      <div
        ref={ref}
        data-testid="listing-image"
        onScroll={(e) => {
          setArmed(true);
          setIndex(Math.round(Math.abs(e.currentTarget.scrollLeft) / e.currentTarget.clientWidth));
        }}
        className="no-scrollbar flex h-full snap-x snap-mandatory overflow-x-auto"
      >
        {photos.map((src, i) => (
          <Link key={src} href={href} tabIndex={-1} aria-hidden className="relative h-full w-full shrink-0 snap-start">
            {(i === 0 || armed) && (
              <Image
                src={src}
                alt=""
                fill
                sizes={sizes}
                loading={loadingHint && i === 0 ? "eager" : "lazy"}
                fetchPriority={loadingHint === "lcp" && i === 0 ? "high" : undefined}
                className="object-cover"
              />
            )}
          </Link>
        ))}
        {photos.length > 1 && (
          <>
            <Arrow side="start" label={t.card.previousPhoto} hidden={index === 0} onClick={() => go(-1)} />
            <Arrow side="end" label={t.card.nextPhoto} hidden={index >= photos.length - 1} onClick={() => go(1)} />
            <span aria-hidden className="pointer-events-none absolute bottom-2.5 left-1/2 z-[2] flex -translate-x-1/2 gap-1">
              {photos.slice(0, MAX_DOTS).map((src, i) => (
                <span key={src} className={cn("size-1.5 rounded-full bg-white transition-opacity", i === Math.min(index, MAX_DOTS - 1) ? "opacity-100" : "opacity-60")} />
              ))}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

function Arrow({ side, label, hidden, onClick }: { side: "start" | "end"; label: string; hidden: boolean; onClick: () => void }) {
  const Icon = side === "start" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn(
        // Mouse: revealed on hover (md+). Keyboard: revealed on focus, at every size.
        "absolute top-1/2 z-[2] grid size-8 -translate-y-1/2 place-items-center rounded-full bg-white/90 opacity-0 shadow-e1 transition-opacity hover:bg-white focus-visible:opacity-100 md:group-hover/photos:opacity-100",
        side === "start" ? "start-3" : "end-3",
        hidden && "hidden",
      )}
    >
      <Icon className="size-4 rtl:-scale-x-100" strokeWidth={2.5} />
    </button>
  );
}
