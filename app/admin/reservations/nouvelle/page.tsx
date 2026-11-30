import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { EntryForm } from "@/components/admin/bookings/EntryForm";
import { ENTRY_KINDS, type EntryKind } from "@/lib/admin/booking-form";
import { staffMessages } from "@/lib/i18n/staff";
import { addDays, isoDay, parseDay } from "@/lib/admin/calendar";
import { cn } from "@/lib/cn";
import { entryListings, entryPricingRules } from "@/lib/server/admin/bookings";
import { requireAdminPage } from "@/lib/server/authz";
import { createEntryAction } from "../actions";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Nouvelle saisie");

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export default function Page({ searchParams }: PageProps<"/admin/reservations/nouvelle">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Search> }) {
  const { user, organizationId } = await requireAdminPage("/admin/reservations/nouvelle");
  const locale = user.locale ?? "fr";
  const t = staffMessages(locale);
  const b = t.bookings;
  const sp = await searchParams;
  const kind: EntryKind = (ENTRY_KINDS as readonly string[]).includes(one(sp.type)) ? (one(sp.type) as EntryKind) : "directe";
  const [listings, rules] = await Promise.all([entryListings(organizationId), entryPricingRules(organizationId)]);
  // Pre-filled from the calendar: ?bien=<id>&du=<yyyy-MM-dd>.
  const bien = listings.some((l) => l.id === one(sp.bien)) ? one(sp.bien) : "";
  const du = parseDay(one(sp.du));
  const initial = { listingId: bien, checkIn: du ? isoDay(du) : "", checkOut: du ? isoDay(addDays(du, 1)) : "" };
  const keep = Object.fromEntries(Object.entries({ bien, du: initial.checkIn }).filter(([, v]) => v));

  return (
    <AdminPage
      title={t.titles["Nouvelle saisie"]}
      locale={locale}
      intro={
        <>
          <Link href="/admin/reservations" className="underline underline-offset-2">
            {t.titles["Réservations"]}
          </Link>{" "}
          · {b.entry.intro[kind]}
        </>
      }
    >
      <nav aria-label={b.entry.kindNav} className="mb-6">
        <ul className="flex flex-wrap gap-2">
          {ENTRY_KINDS.map((k) => (
            <li key={k}>
              <Link
                href={`/admin/reservations/nouvelle?${new URLSearchParams({ ...keep, type: k })}`}
                aria-current={k === kind ? "page" : undefined}
                className={cn(
                  "inline-flex h-10 items-center rounded-pill border px-4 font-medium",
                  k === kind ? "border-ink bg-ink text-white" : "border-line bg-white hover:bg-surface-2",
                )}
              >
                {b.kind[k]}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <EntryForm key={kind} kind={kind} action={createEntryAction.bind(null, kind)} listings={listings} rules={rules} initial={initial} t={{ entry: b.entry, source: b.source, channel: b.channel, nights: t.common.nights, guests: t.common.guests }} locale={locale} />
    </AdminPage>
  );
}
