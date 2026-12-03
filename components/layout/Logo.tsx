"use client";

import { LocaleLink, useSiteI18n } from "@/components/i18n/SiteI18n";

/**
 * The Sigma mark: a capital sigma (Σ) with slab serifs, in the spirit of the display face, drawn as one path so it
 * needs no font and takes the colour of its parent (text-brand). 3.4-unit bars on a 32-unit grid, the diagonals
 * meeting at two thirds of the width. app/icon.svg is the same letter in white on a rounded brand square, over a
 * thin gold eight-pointed star (the zellige of the guest pages).
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <path d="M7 4h18.6v5.2h-3.2V7.4H12.4l6.2 8.6-6.2 8.6h10V23h3.2v5H7v-1.9L14.2 16 7 5.9Z" fill="currentColor" />
    </svg>
  );
}

/** Header logo: the mark plus the lowercase wordmark from lg up, the mark alone below (`markOnly` for the phone row). */
export function Logo({ markOnly = false }: { markOnly?: boolean }) {
  const { t } = useSiteI18n();
  return (
    <LocaleLink href="/" aria-label={t.brand.home} className="flex w-fit shrink-0 items-center gap-1.5 justify-self-start text-brand">
      <LogoMark className="size-[30px]" />
      {!markOnly && <span className="hidden font-display text-[27px] font-semibold leading-none tracking-[-0.02em] lg:inline">sigma</span>}
    </LocaleLink>
  );
}
