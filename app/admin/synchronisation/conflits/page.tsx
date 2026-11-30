import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ConflictActions } from "@/components/admin/channels/ChannelForms";
import { SyncTabs } from "@/components/admin/channels/SyncTabs";
import { fill, staffDate, staffDateTime, staffMessages } from "@/lib/i18n/staff";
import { isolate } from "@/lib/i18n/staff/text";
import { requireAdminPage } from "@/lib/server/authz";
import { listConflicts, syncAlerts } from "@/lib/server/channels/conflicts";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Conflits de réservation");

/** Synchronisation → Conflits (ADMIN, Lot 7): double bookings found by the imports, and how to resolve them. */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { organizationId, user } = await requireAdminPage("/admin/synchronisation");
  const locale = user.locale ?? "fr";
  const st = staffMessages(locale);
  const s = st.sync;
  const x = s.conflicts;
  const src = st.bookings.source;
  const day = (d: string) => staffDate(new Date(`${d}T00:00:00Z`), locale);
  const dt = (d: Date) => staffDateTime(d, locale);
  const [open, resolved, alerts] = await Promise.all([listConflicts(organizationId, { status: "OPEN" }), listConflicts(organizationId, { status: "RESOLVED", take: 30 }), syncAlerts(organizationId)]);
  return (
    <AdminPage
      title={st.titles["Conflits de réservation"]}
      locale={locale}
      intro={
        <>
          <Link href="/admin/synchronisation" className="underline underline-offset-2">
            {st.titles["Synchronisation"]}
          </Link>
          {x.intro}
        </>
      }
    >
      <SyncTabs current="conflits" alerts={alerts} t={s.tabs} />
      <div className="space-y-6">
        {open.length === 0 ? (
          <p className="rounded-lg border border-line bg-white p-4 text-ink-muted" data-testid="no-conflicts">
            {x.none}
          </p>
        ) : (
          <ul className="space-y-3" data-testid="open-conflicts">
            {open.map((c) => (
              <li key={c.id} className="rounded-lg border-2 border-error bg-white p-4 md:p-5" data-testid="conflict">
                <p className="font-semibold">
                  <Link href={`/admin/biens/${c.listingId}/plateformes`} className="hover:underline">
                    {c.listingTitle}
                  </Link>
                </p>
                <p className="mt-1">
                  {fill(c.origin === "EMAIL" ? x.email : x.import, { source: src[c.source] })}
                  {c.block ? x.blocked : ""}
                  {x.from}
                  <strong>{day(c.checkIn)}</strong>
                  {x.to}
                  <strong>{day(c.checkOut)}</strong>
                  {fill(x.ref, { ref: isolate(c.externalRef, locale) })}
                </p>
                <p className="mt-1">
                  {x.against}
                  {c.blockingBookingId ? (
                    <Link href={`/admin/reservations/${c.blockingBookingId}`} className="font-semibold underline underline-offset-2">
                      {src[c.blockingSource]}
                      {c.blockingRef ? ` (${c.blockingRef})` : ""}
                    </Link>
                  ) : (
                    src[c.blockingSource]
                  )}
                  {fill(x.stay, { from: day(c.blockingCheckIn), to: day(c.blockingCheckOut) })}
                </p>
                <p className="mt-1 text-caption text-ink-muted">
                  {fill(x.detected, { detected: dt(c.detectedAt), seen: dt(c.lastSeenAt) })}
                  {c.blockingSource !== "DIRECT" && c.blockingSource !== "OWNER" && fill(x.cancelToo, { source: src[c.blockingSource] })}
                </p>
                <div className="mt-3">
                  <ConflictActions conflictId={c.id} canReplace t={s.forms} />
                </div>
              </li>
            ))}
          </ul>
        )}
        <section aria-labelledby="resolved-title">
          <h2 id="resolved-title" className="mb-3 text-title-s font-semibold">
            {x.resolved}
          </h2>
          {resolved.length === 0 ? (
            <p className="text-ink-muted">{x.noneResolved}</p>
          ) : (
            <ul className="divide-y divide-line rounded-lg border border-line bg-white">
              {resolved.map((c) => (
                <li key={c.id} className="px-4 py-3">
                  <p className="font-medium">
                    {c.listingTitle} · {src[c.source]}
                    {fill(x.stay, { from: day(c.checkIn), to: day(c.checkOut) })}
                  </p>
                  <p className="text-caption text-ink-muted">
                    {c.resolution ? s.resolution[c.resolution] : ""} · {c.resolvedAt ? dt(c.resolvedAt) : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AdminPage>
  );
}
