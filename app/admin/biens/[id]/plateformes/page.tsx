import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { SyncJournal } from "@/components/admin/channels/SyncJournal";
import { BookingRulesForm, FeedCard } from "@/components/admin/channels/ChannelForms";
import { ListingTabs } from "@/components/admin/guide/ListingTabs";
import { feedStatusText } from "@/lib/admin/channels";
import type { ChecklistItem } from "@/lib/channels/guides";

import { requireAdminPage } from "@/lib/server/authz";
import { listConflicts, syncJournal } from "@/lib/server/channels/conflicts";
import { listingChannels } from "@/lib/server/channels/feeds";
import { publicOrigin } from "@/lib/server/guide/share";
import { ID_RE } from "@/lib/server/schemas";
import { fill, staffDate, staffDateTime, staffMessages, type StaffLocale } from "@/lib/i18n/staff";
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
  const S = t.sync;
  const G = S.guide;
  const dt = (d: Date) => staffDateTime(d, locale);
  // The checklist in the member's language (lib/channels/guides.ts builds it in French).
  const checks = (f: { checklist: ChecklistItem[]; exportLastReadAt: Date | null; lastSuccessAt: Date | null }): ChecklistItem[] =>
    f.checklist.map((c) => ({
      ...c,
      label: G.items[c.key],
      detail:
        c.key === "exportPasted"
          ? f.exportLastReadAt
            ? fill(G.readOn, { date: dt(f.exportLastReadAt) })
            : null
          : c.key === "testDone"
            ? f.lastSuccessAt
              ? fill(G.lastSuccess, { date: dt(f.lastSuccessAt) })
              : G.noSuccess
            : null,
    }));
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
        <BookingRulesForm listingId={l.id} preparationDays={l.preparationDays} minNoticeDays={l.minNoticeDays} t={S.forms} />
        {l.feeds.map((f) => (
          <FeedCard
            key={f.source}
            listingId={l.id}
            source={f.source}
            label={S.platform[f.source]}
            exportUrl={f.exportUrl}
            exportRevoked={f.exportRevoked}
            importHost={f.importHost}
            importHint={G.hints[f.source].import}
            exportHint={G.hints[f.source].export}
            status={feedStatusText(f, S.status, locale)}
            guide={{ ...G.platforms[f.source], rulesSteps: G.rulesSteps }}
            caveat={G.caveat}
            test={G.test}
            checklist={checks(f)}
            platformListingId={f.platformListingId}
            platformListingName={f.platformListingName}
            t={S.forms}
            guideTexts={G}
          />
        ))}
        <section aria-labelledby="journal-title">
          <h2 id="journal-title" className="mb-3 text-title-s font-semibold">
            {S.overview.journal}
          </h2>
          <SyncJournal runs={runs} showListing={false} locale={locale} />
        </section>
      </div>
    </AdminPage>
  );
}
