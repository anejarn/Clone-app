"use client";

import { LocaleLink, useSiteI18n } from "@/components/i18n/SiteI18n";
import { cn } from "@/lib/cn";

/**
 * The Sigma mark: a capital sigma (Σ) with slab serifs, in the spirit of the display face, set inside the thin
 * eight-pointed star of the zellige (the pattern of every guest page). Two paths, no font, no image: the star is
 * gold, the letter takes the colour of its parent (text-brand in the header, white on blue). app/icon.svg is the
 * same lockup in white on a rounded brand square.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <path d="M16.00 0.70 L20.80 4.41 L26.82 5.18 L27.59 11.20 L31.30 16.00 L27.59 20.80 L26.82 26.82 L20.80 27.59 L16.00 31.30 L11.20 27.59 L5.18 26.82 L4.41 20.80 L0.70 16.00 L4.41 11.20 L5.18 5.18 L11.20 4.41Z" fill="none" stroke="#D9A441" strokeWidth="1" strokeLinejoin="round" />
      <path d="M7 4h18.6v5.2h-3.2V7.4H12.4l6.2 8.6-6.2 8.6h10V23h3.2v5H7v-1.9L14.2 16 7 5.9Z" transform="translate(16 16) scale(0.62) translate(-16 -16)" fill="currentColor" />
    </svg>
  );
}

/** The name, set in the display face in spaced capitals; next to the mark, or alone. */
export function Wordmark({ className }: { className?: string }) {
  return <span className={cn("font-display text-[18px] font-medium uppercase leading-none tracking-[0.22em]", className)}>SIGMA</span>;
}

/** Header logo: the mark plus the wordmark from lg up, the mark alone below (`markOnly` for the phone row). */
export function Logo({ markOnly = false }: { markOnly?: boolean }) {
  const { t } = useSiteI18n();
  return (
    <LocaleLink href="/" aria-label={t.brand.home} className="flex w-fit shrink-0 items-center gap-2 justify-self-start text-brand">
      <LogoMark className="size-[30px]" />
      {!markOnly && <Wordmark className="hidden lg:inline" />}
    </LocaleLink>
  );
}
