"use client";

import { Search } from "lucide-react";
import { useSiteI18n } from "@/components/i18n/SiteI18n";
import { cn } from "@/lib/cn";
import type { SearchDraft } from "@/lib/search/useSearchDraft";
import type { Segment } from "./BigSearch";
import { datesLabel, guestsLabel } from "./summary";

export function CompactSearch({ draft, onOpen }: { draft: SearchDraft; onOpen: (s: Segment) => void }) {
  const { t, locale } = useSiteI18n();
  const s = t.search;
  const guests = guestsLabel(draft.guests, t.counts, locale);
  // [segment, label, muted]
  const items: [Segment, string, boolean][] = [
    ["where", draft.where || s.anywhere, false],
    ["when", datesLabel(draft.range, locale) ?? s.noDates, false],
    ["who", guests ?? s.guests, !guests],
  ];
  return (
    <div
      data-testid="little-search"
      className="flex h-12 items-center rounded-pill border border-line bg-white ps-2 shadow-e1 transition-shadow hover:shadow-popover"
    >
      {items.map(([seg, label, muted], i) => (
        <span key={seg} className="flex items-center">
          {i > 0 && <span aria-hidden className="h-6 w-px bg-line" />}
          <button
            type="button"
            onClick={() => onOpen(seg)}
            className={cn("max-w-[180px] truncate px-4 font-medium", muted && "font-normal text-ink-muted")}
          >
            {label}
          </button>
        </span>
      ))}
      <button
        type="button"
        aria-label={s.submit}
        onClick={() => onOpen("where")}
        className="me-2 grid size-8 place-items-center rounded-full bg-brand text-white hover:bg-brand-strong"
      >
        <Search className="size-3.5" strokeWidth={3} />
      </button>
    </div>
  );
}
