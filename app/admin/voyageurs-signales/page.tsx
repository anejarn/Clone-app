import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { DeleteGuestFlagButton, EraseForm, RetentionDaysForm } from "@/components/admin/guest-flags/GuestFlagForms";
import { fill, plural, staffDate, staffDateTime, staffMessages } from "@/lib/i18n/staff";
import { guestFlagRetention, listGuestFlags } from "@/lib/server/admin/guest-flags";
import { requireAdminPage } from "@/lib/server/authz";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Voyageurs signalés");

const card = "rounded-lg border border-line bg-white p-4 md:p-6";

/**
 * Voyageurs signalés (Lot 9c, associés only): the organization's internal list of guests with a problem, made from a
 * stay's page (« Signaler ce voyageur »), with the erasure on request and the retention setting. The provisional
 * loi 09-08 notice is shown first.
 */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const access = await requireAdminPage("/admin/voyageurs-signales");
  const [flags, days] = await Promise.all([listGuestFlags(access), guestFlagRetention(access.organizationId)]);
  const locale = access.user.locale ?? "fr";
  const st = staffMessages(locale);
  const x = st.guestFlags;
  const d = (v: Date) => staffDate(v, locale);
  return (
    <AdminPage title={st.titles["Voyageurs signalés"]} intro={x.intro} locale={locale}>
      <div className="space-y-8">
        <p role="note" className="rounded-lg border-2 border-error bg-white p-4 text-error" data-testid="guest-flag-notice">
          <strong>{x.law}</strong>
          {x.notice}
        </p>
        <p className="text-ink-muted">{x.how}</p>
        <section aria-labelledby="flags-title" className="space-y-3">
          <h2 id="flags-title" className="text-title-m font-semibold">
            {plural(x.count, flags.length, locale)}
          </h2>
          {flags.length === 0 ? (
            <p className="text-ink-muted" data-testid="guest-flags-empty">
              {x.none}
            </p>
          ) : (
            <ul className="space-y-3" data-testid="guest-flag-list">
              {flags.map((f) => (
                <li key={f.id} className={card} data-testid="guest-flag">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 font-semibold">
                        <ShieldAlert className="size-4 text-error" aria-hidden="true" />
                        {fill(x.on, { category: st.bookings.flagCategory[f.category], date: d(f.incidentDate) })}
                      </p>
                      <p className="text-caption text-ink-muted">
                        {fill(x.by, { name: f.authorName ?? x.formerPartner, date: staffDateTime(f.createdAt, locale) })}
                        {f.booking && (
                          <>
                            {" · "}
                            <Link href={`/admin/reservations/${f.booking.id}`} className="underline underline-offset-2">
                              {fill(x.stay, { guest: f.booking.guestName ?? st.common.guest, listing: f.booking.listingTitle, from: d(f.booking.checkIn), to: d(f.booking.checkOut) })}
                            </Link>
                          </>
                        )}
                      </p>
                    </div>
                    <DeleteGuestFlagButton flagId={f.id} t={x.forms} />
                  </div>
                  <p className="mt-2 whitespace-pre-line">{f.note ?? x.unreadable}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="erase-title" className={`${card} space-y-3`}>
          <h2 id="erase-title" className="text-title-s font-semibold">
            {x.erase}
          </h2>
          <p className="text-ink-muted">{x.eraseHelp}</p>
          <EraseForm t={x.forms} />
        </section>
        <section aria-labelledby="retention-title" className={`${card} space-y-3`}>
          <h2 id="retention-title" className="text-title-s font-semibold">
            {x.retention}
          </h2>
          <p className="text-ink-muted">
            {x.retentionHelp}
            <strong>{x.provisional}</strong>
          </p>
          <RetentionDaysForm days={days} t={x.forms} />
        </section>
      </div>
    </AdminPage>
  );
}
