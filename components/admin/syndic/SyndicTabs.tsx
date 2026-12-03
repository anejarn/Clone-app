import Link from "next/link";
import type { StaffMessages } from "@/lib/i18n/staff";

export type SyndicTab = keyof StaffMessages["syndic"]["tabs"];

const PATHS: Record<SyndicTab, string> = {
  overview: "",
  lots: "/lots",
  owners: "/coproprietaires",
  budget: "/budget",
  calls: "/appels",
  payments: "/encaissements",
  invoices: "/factures",
  tickets: "/tickets",
  rounds: "/rondes",
  assemblies: "/assemblees",
  settings: "/parametres",
};

/** The tabs of a copropriété in the Syndic section (V2-5), scrollable on a phone. */
export function SyndicTabs({ coproId, active, t }: { coproId: string; active: SyndicTab; t: StaffMessages["syndic"] }) {
  return (
    <nav aria-label={t.title} className="-mx-4 mb-6 overflow-x-auto px-4 md:mx-0 md:px-0">
      <Link href="/admin/syndic" className="mb-2 inline-block text-caption underline">
        {t.back}
      </Link>
      <ul className="flex gap-1">
        {(Object.keys(PATHS) as SyndicTab[]).map((k) => (
          <li key={k}>
            <Link
              href={`/admin/syndic/${coproId}${PATHS[k]}`}
              aria-current={k === active ? "page" : undefined}
              className={`inline-flex h-10 items-center whitespace-nowrap rounded-full px-4 text-body font-medium ${k === active ? "bg-ink text-white" : "border border-line bg-white text-ink hover:bg-surface-2"}`}
            >
              {t.tabs[k]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export const tableClass = "w-full text-caption";
export const th = "p-2 text-start font-medium text-ink-muted";
export const td = "p-2 align-top";
export const box = "rounded-lg border border-line bg-white p-4 md:p-6";
