import Link from "next/link";
import type { StaffMessages } from "@/lib/i18n/staff";

/** The three parts of the residents' services section (V2-6). */
export function ResidentTabs({ t, active }: { t: StaffMessages["resident"]; active: "requests" | "plans" | "catalogue" }) {
  const tabs = [
    { key: "requests", href: "/admin/services-residents" },
    { key: "plans", href: "/admin/services-residents/suivis" },
    { key: "catalogue", href: "/admin/services-residents/catalogue" },
  ] as const;
  return (
    <nav aria-label={t.title} className="mb-6 overflow-x-auto">
      <ul className="flex gap-2">
        {tabs.map((x) => (
          <li key={x.key}>
            <Link
              href={x.href}
              aria-current={x.key === active ? "page" : undefined}
              className={`inline-flex h-10 items-center whitespace-nowrap rounded-full px-4 text-caption font-semibold ${x.key === active ? "bg-ink text-white" : "border border-line bg-white"}`}
            >
              {t.tabs[x.key]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export const residentCard = "rounded-lg border border-line bg-white p-4 md:p-5";
