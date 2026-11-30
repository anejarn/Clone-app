import Link from "next/link";
import type { StaffMessages } from "@/lib/i18n/staff";
import type { SyncAlerts } from "@/lib/server/channels/conflicts";

/**
 * The pages of Synchronisation (Lot 7): overview, conflicts, booking e-mails to handle and prices to report (7b), each
 * with its count as a badge.
 */
export function SyncTabs({ current, alerts, t }: { current: "apercu" | "conflits" | "emails" | "prix"; alerts: SyncAlerts; t: StaffMessages["sync"]["tabs"] }) {
  const tabs = [
    { key: "apercu", label: t.apercu, href: "/admin/synchronisation", count: 0 },
    { key: "conflits", label: t.conflits, href: "/admin/synchronisation/conflits", count: alerts.openConflicts },
    { key: "emails", label: t.emails, href: "/admin/synchronisation/emails", count: alerts.emailsPending },
    { key: "prix", label: t.prix, href: "/admin/synchronisation/prix", count: alerts.priceReminders },
  ] as const;
  return (
    <nav aria-label={t.nav} className="mb-6 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={tab.key === current ? "page" : undefined}
          className={`-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 font-semibold ${tab.key === current ? "border-ink text-ink" : "border-transparent text-ink-muted hover:text-ink"}`}
        >
          {tab.label}
          {tab.count > 0 && (
            <span className={`rounded-pill px-2 py-0.5 text-caption font-semibold text-white ${tab.key === "prix" ? "bg-[#8a5a00]" : "bg-error"}`} data-testid={`sync-badge-${tab.key}`}>
              <span className="sr-only">(</span>
              {tab.count}
              <span className="sr-only">)</span>
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
