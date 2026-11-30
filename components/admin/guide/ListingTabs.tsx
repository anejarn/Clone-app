import Link from "next/link";
import type { StaffMessages } from "@/lib/i18n/staff";

/** Tabs of a home's pages in Biens: its fiche, its welcome guide, its platforms (calendar sync, Lot 7) and its texts written by the AI (Lot 13). */
export function ListingTabs({ listingId, current, t }: { listingId: string; current: "fiche" | "guide" | "plateformes" | "textes"; t: StaffMessages["listings"]["tabs"] }) {
  const tabs = [
    { key: "fiche", label: t.fiche, href: `/admin/biens/${listingId}` },
    { key: "guide", label: t.guide, href: `/admin/biens/${listingId}/guide` },
    { key: "plateformes", label: t.plateformes, href: `/admin/biens/${listingId}/plateformes` },
    { key: "textes", label: t.textes, href: `/admin/biens/${listingId}/textes` },
  ] as const;
  return (
    <nav aria-label={t.label} className="flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={tab.key === current ? "page" : undefined}
          className={`-mb-px shrink-0 border-b-2 px-4 py-2.5 font-semibold ${tab.key === current ? "border-ink text-ink" : "border-transparent text-ink-muted hover:text-ink"}`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
