import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { SyncJournal } from "@/components/admin/channels/SyncJournal";
import { BookingRulesForm, FeedCard } from "@/components/admin/channels/ChannelForms";
import { ListingTabs } from "@/components/admin/guide/ListingTabs";
import { feedStatus } from "@/lib/admin/channels";
import { COMMON_TEST, GUIDE_CAVEAT } from "@/lib/channels/guides";
import { requireAdminPage } from "@/lib/server/authz";
import { listConflicts, syncJournal } from "@/lib/server/channels/conflicts";
import { listingChannels } from "@/lib/server/channels/feeds";
import { publicOrigin } from "@/lib/server/guide/share";
import { ID_RE } from "@/lib/server/schemas";
import { fill, staffDate, staffMessages, type StaffLocale } from "@/lib/i18n/staff";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Plateformes du bien");

/** Biens → a home → Plateformes (ADMIN): export links, platforms' iCal links, sync state, double-booking rules (Lot 7). */
export default function Page({ params }: PageProps<"/admin/biens/[id]/plateformes">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

const day = (s: string, locale: StaffLocale) => staffDate(new Date(`${s}T00:00:00Z`), locale);

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { user, organizationId } = await requireAdminPage("/admin/biens");
  const locale = user.locale ?? "fr";
  const t = staffMessages(locale);
  const P = t.listings.platforms;
  const { id } = await params;
  const origin = await publicOrigin();
  // Another organization's listing is "not found", as an unknown one.
  const l = ID_RE.test(id) ? await listingChannels(organizationId, id, origin) : null;
  if (!l) notFound();
  const [conflicts, runs] = await Promise.all([listConflicts(organizationId, { listingId: l.id, status: "OPEN" }), syncJournal(organizationId, { listingId: l.id, take: 20 })]);
  return (
    <AdminPage
      title={l.title}
      locale={locale}
      intro={
        <>
          <Link href="/admin/biens" className="underline underline-offset-2">
            {t.titles.Biens}
          </Link>{" "}
          · {t.listings.tabs.plateformes} · {l.placeName}
        </>
      }
    >
      <div className="space-y-5">
        <ListingTabs listingId={l.id} current="plateformes" t={t.listings.tabs} />
        <p className="text-ink-muted">{P.intro}</p>
        {conflicts.length > 0 && (
          <section className="rounded-lg border-2 border-error bg-white p-4 md:p-5" data-testid="listing-conflicts">
            <h2 className="flex items-center gap-2 font-semibold text-error">
              <AlertTriangle className="size-5" aria-hidden="true" />
              {fill(P.conflicts, { n: conflicts.length })}
            </h2>
            <ul className="mt-2 list-disc ps-5">
              {conflicts.map((c) => (
                <li key={c.id}>
                  {fill(P.conflict, {
                    source: t.bookings.source[c.source],
                    from: day(c.checkIn, locale),
                    to: day(c.checkOut, locale),
                    other: t.bookings.source[c.blockingSource],
                    otherFrom: day(c.blockingCheckIn, locale),
                    otherTo: day(c.blockingCheckOut, locale),
                  })}
                </li>
              ))}
            </ul>
            <Link href="/admin/synchronisation/conflits" className="mt-2 inline-block font-semibold underline underline-offset-2">
              {P.resolve}
            </Link>
          </section>
        )}
        {/* The sync forms and platform guides go with the Synchronisation section, not translated yet (docs/I18N_EQUIPE.md). */}
        <div lang="fr" dir="ltr" className="space-y-5">
        <BookingRulesForm listingId={l.id} preparationDays={l.preparationDays} minNoticeDays={l.minNoticeDays} />
        {l.feeds.map((f) => (
          <FeedCard
            key={f.source}
            listingId={l.id}
            source={f.source}
            label={f.label}
            exportUrl={f.exportUrl}
            exportRevoked={f.exportRevoked}
            importHost={f.importHost}
            importHint={f.importHint}
            exportHint={f.exportHint}
            status={feedStatus(f)}
            guide={f.guide}
            caveat={GUIDE_CAVEAT}
            test={COMMON_TEST}
            checklist={f.checklist}
            platformListingId={f.platformListingId}
            platformListingName={f.platformListingName}
          />
        ))}
        <section aria-labelledby="journal-title">
          <h2 id="journal-title" className="mb-3 text-title-s font-semibold">
            Journal des synchronisations
          </h2>
          <SyncJournal runs={runs} showListing={false} />
        </section>
        </div>
      </div>
    </AdminPage>
  );
}
