import Link from "next/link";

/** The three parts of the Messagerie (Lot 8): conversations, messages to send by hand, templates. */
export function MessagingTabs({ current, toSend, unread }: { current: "inbox" | "send" | "templates"; toSend: number; unread: number }) {
  const tabs = [
    { key: "inbox", href: "/admin/messagerie", label: `Conversations${unread ? ` (${unread} non lue${unread > 1 ? "s" : ""})` : ""}` },
    { key: "send", href: "/admin/messagerie/a-envoyer", label: `À envoyer${toSend ? ` (${toSend})` : ""}` },
    { key: "templates", href: "/admin/messagerie/modeles", label: "Modèles et messages automatiques" },
  ] as const;
  return (
    <nav aria-label="Messagerie" className="mb-5 flex flex-wrap gap-2 border-b border-line pb-3">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={current === t.key ? "page" : undefined}
          className={`inline-flex h-10 items-center rounded-pill px-4 font-semibold ${current === t.key ? "bg-ink text-white" : "border border-line bg-white text-ink hover:bg-surface-2"}`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
