import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { fieldClass, labelClass } from "@/components/quality/ActionForm";
import { JournalList } from "@/components/revenue/JournalList";
import type { PriceChangeTarget, RevenueChangeOrigin } from "@/lib/generated/prisma/enums";
import { staffMessages } from "@/lib/i18n/staff";
import { isoNight } from "@/lib/pricing";
import { staffToday } from "@/lib/server/admin/bookings";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { journalBatches } from "@/lib/server/revenue/journal";
import { ID_RE } from "@/lib/server/schemas";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Journal des prix");

const TARGETS: PriceChangeTarget[] = ["NIGHT", "LISTING", "RULE"];
const ORIGINS: RevenueChangeOrigin[] = ["MANUAL", "ACCEPTED", "AUTO", "IMPORT", "UNDO"];

/** V2-4: every price change of the organization (associés), filtered by home, what and origin, with undo. */
export default function Page({ searchParams }: PageProps<"/admin/revenus/journal">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { organizationId, user } = await requireAdminPage("/admin/revenus");
  const locale = user.locale ?? "fr";
  const m = staffMessages(locale);
  const t = m.dynamic.journal;
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const listingId = ID_RE.test(one("logement")) ? one("logement") : undefined;
  const target = (TARGETS as string[]).includes(one("objet")) ? (one("objet") as PriceChangeTarget) : undefined;
  const origin = (ORIGINS as string[]).includes(one("origine")) ? (one("origine") as RevenueChangeOrigin) : undefined;
  const [homes, batches] = await Promise.all([
    db.listing.findMany({ where: { organizationId, category: "HOME" }, select: { id: true, title: true }, orderBy: [{ title: "asc" }, { id: "asc" }] }),
    journalBatches(organizationId, { listingId, target, origin }, isoNight(staffToday())),
  ]);
  return (
    <AdminPage title={t.title} intro={t.intro} locale={locale}>
      <Link href="/admin/revenus" className="mb-4 inline-block font-medium underline underline-offset-2">
        {m.revenue.back}
      </Link>
      <form method="get" className="mb-6 grid gap-3 rounded-lg border border-line bg-white p-4 sm:grid-cols-4 sm:items-end">
        <label className="block">
          <span className={labelClass}>{t.filters.listing}</span>
          <select name="logement" defaultValue={listingId ?? ""} className={fieldClass}>
            <option value="">{t.filters.allListings}</option>
            {homes.map((h) => (
              <option key={h.id} value={h.id}>
                {h.title}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={labelClass}>{t.filters.target}</span>
          <select name="objet" defaultValue={target ?? ""} className={fieldClass}>
            <option value="">{t.filters.allTargets}</option>
            {TARGETS.map((x) => (
              <option key={x} value={x}>
                {t.target[x]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={labelClass}>{t.filters.origin}</span>
          <select name="origine" defaultValue={origin ?? ""} className={fieldClass}>
            <option value="">{t.filters.allOrigins}</option>
            {ORIGINS.map((x) => (
              <option key={x} value={x}>
                {t.origin[x]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="h-11 rounded-sm bg-ink px-4 font-semibold text-white">
          {t.filters.apply}
        </button>
      </form>
      <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-label={t.title}>
        <JournalList batches={batches} t={t} locale={locale} />
      </section>
    </AdminPage>
  );
}
