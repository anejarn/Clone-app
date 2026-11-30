import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { DeclareButton } from "@/components/admin/declarations/StayActions";
import { CheckinCard } from "@/components/admin/declarations/CheckinCard";
import { TaxSummary } from "@/components/admin/declarations/TaxSummary";
import { TravelerCapture } from "@/components/admin/declarations/TravelerCapture";
import { countries } from "@/lib/declarations/countries";
import { fill, plural, staffDateTime, staffMessages } from "@/lib/i18n/staff";
import { isolate } from "@/lib/i18n/staff/text";
import { requireAdminPage } from "@/lib/server/authz";
import { stayCheckin } from "@/lib/server/checkin/team";
import { getBookingTax } from "@/lib/server/declarations/tax";
import { travelersForCapture, travelerSummary } from "@/lib/server/declarations/travelers";
import { AppError } from "@/lib/server/errors";
import { ID_RE } from "@/lib/server/schemas";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Fiches voyageurs");

const jjmmaaaa = (iso: string) => iso.split("-").reverse().join("/");

/** The travellers of one stay (associés): their fiches, document photos, declared or not, and the stay's tax. */
export default function Page({ params }: PageProps<"/admin/declarations/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAdminPage("/admin/declarations");
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale);
  const d = t.declarations;
  const day = (iso: string) => isolate(jjmmaaaa(iso), locale);
  const { id } = await params;
  if (!ID_RE.test(id)) notFound();
  const data = await travelersForCapture(access, { bookingId: id }).catch((e) => {
    if (e instanceof AppError && e.status === 404) return null;
    throw e;
  });
  if (!data) notFound();
  const { stay, travelers, purge } = data;
  const [summary, tax, checkin] = await Promise.all([travelerSummary(access.organizationId, stay.bookingId), getBookingTax(access.organizationId, stay.bookingId), stayCheckin(access, { bookingId: stay.bookingId })]);
  const writable = stay.status === "CONFIRMED";

  return (
    <AdminPage
      title={fill(d.sheet.title, { name: stay.guestName ?? t.common.guestNoName })}
      locale={locale}
      intro={
        <>
          <Link href="/admin/declarations" className="underline underline-offset-2">
            {t.titles["Déclarations"]}
          </Link>{" "}
          · {stay.listingTitle} · {fill(d.stay, { from: day(stay.checkIn), to: day(stay.checkOut) })} ·{" "}
          <Link href={`/admin/reservations/${stay.bookingId}`} className="underline underline-offset-2">
            {d.sheet.booking}
          </Link>
        </>
      }
    >
      <div className="space-y-5">
        <p className="flex items-start gap-2 rounded-lg border border-line bg-white p-4 text-caption text-ink-muted">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
          <span>{fill(d.sheet.privacy, { date: summary ? day(summary.purgeOn) : "—" })}</span>
        </p>
        {purge && (
          <p role="status" className="rounded-lg border border-line bg-surface-2 p-4" data-testid="identity-purged">
            {fill(plural(d.sheet.purged, purge.travelerCount, locale), { date: staffDateTime(new Date(purge.purgedAt), locale) })}
          </p>
        )}
        {!writable && <p className="rounded-lg border border-line bg-white p-4 text-ink-muted">{d.sheet.cancelled}</p>}
        <CheckinCard checkin={checkin} scope={{ bookingId: stay.bookingId }} writable={writable} t={d} locale={locale} />
        <TravelerCapture
          scope={{ bookingId: stay.bookingId }}
          stay={stay}
          travelers={travelers}
          countries={countries(locale)}
          t={d}
          locale={locale}
          canViewDocuments
          writable={writable}
        />
        {travelers.length > 0 && (
          <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="declared-title">
            <h2 id="declared-title" className="text-title-s font-semibold">
              {d.sheet.online}
            </h2>
            <p className="mt-1 text-ink-muted">
              {fill(d.sheet.declaredOf, { n: summary?.declared ?? 0, total: travelers.length })} {d.formatWarning}
              {summary && summary.pendingReview > 0 && fill(d.sheet.pendingFirst, { n: summary.pendingReview })}
            </p>
            <div className="mt-3">
              <DeclareButton bookingId={stay.bookingId} declared={!!summary && summary.declared === travelers.length} t={d.buttons} />
            </div>
          </section>
        )}
        <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="tax-title">
          <h2 id="tax-title" className="mb-3 text-title-s font-semibold">
            {d.sheet.tax}
          </h2>
          <TaxSummary bookingId={stay.bookingId} tax={tax} writable t={d} locale={locale} />
        </section>
      </div>
    </AdminPage>
  );
}
