import Link from "next/link";
import type { StaffLocale, StaffMessages } from "@/lib/i18n/staff";
import { plural } from "@/lib/i18n/staff/text";

/** The three parts of the Messagerie (Lot 8): conversations, messages to send by hand, templates (member's language). */
export function MessagingTabs({ current, toSend, unread, t, locale }: { current: "inbox" | "send" | "templates"; toSend: number; unread: number; t: StaffMessages["messaging"]["tabs"]; locale: StaffLocale }) {
  const tabs = [
    { key: "inbox", href: "/admin/messagerie", label: `${t.inbox}${unread ? plural(t.unread, unread, locale) : ""}` },
    { key: "send", href: "/admin/messagerie/a-envoyer", label: `${t.send}${toSend ? ` (${toSend})` : ""}` },
    { key: "templates", href: "/admin/messagerie/modeles", label: t.templates },
  ] as const;
  return (
    <nav aria-label={t.nav} className="mb-5 flex flex-wrap gap-2 border-b border-line pb-3">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={current === tab.key ? "page" : undefined}
          className={`inline-flex h-10 items-center rounded-pill px-4 font-semibold ${current === tab.key ? "bg-ink text-white" : "border border-line bg-white text-ink hover:bg-surface-2"}`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
