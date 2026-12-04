import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

const WIDTHS = { wide: "max-w-[1760px]", page: "max-w-[1180px]", form: "max-w-[960px]", text: "max-w-[820px]" };

/**
 * The opening band of a guest page, the same on every one: sand, the zellige in brand blue, a small eyebrow or
 * breadcrumb, the title in the display face under its gold rule, a lead. `aside` sits at the end of the title row
 * (a save button). The band is full width; its content follows the page's own width.
 */
export function PageBand({
  width = "wide",
  eyebrow,
  title,
  lead,
  aside,
  children,
  className,
}: {
  width?: keyof typeof WIDTHS;
  eyebrow?: ReactNode;
  title: ReactNode;
  lead?: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("relative overflow-hidden bg-sand", className)} data-testid="page-band">
      <div aria-hidden className="sigma-pattern-ink pointer-events-none absolute inset-0 opacity-[0.16]" />
      <div className={cn("gutter relative mx-auto py-9 md:py-12", WIDTHS[width])}>
        {eyebrow && <div className="mb-3 text-caption font-semibold uppercase tracking-[0.14em] text-terracotta">{eyebrow}</div>}
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">{title}</div>
          {aside}
        </div>
        {lead && <div className="mt-3 max-w-[64ch] text-body-l leading-6 text-ink">{lead}</div>}
        {children}
      </div>
    </div>
  );
}

/** The class of a band's h1. */
export const BAND_TITLE = "title-rule font-display text-title-l font-semibold tracking-[-0.01em] text-brand-deep md:text-[40px] md:leading-[46px]";
