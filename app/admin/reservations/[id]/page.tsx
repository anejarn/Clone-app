import { CalendarDays, CheckCircle2, IdCard, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { CancelForm, RescheduleForm } from "@/components/admin/bookings/BookingActions";
import { BookingDetail, bookingTexts, bookingTitle } from "@/components/admin/bookings/BookingDetail";
import { GuideLinkCard } from "@/components/admin/guide/GuideForms";
import { CheckinStatusBadge } from "@/components/admin/declarations/CheckinCard";
import { TaxSummary } from "@/components/admin/declarations/TaxSummary";
import { SplitCard } from "@/components/admin/finances/FinanceViews";
import { AuditList } from "@/components/admin/users/AuditList";
import { OpenConversationButton } from "@/components/admin/messaging/MessagingPanels";
import { bookingAutoMessages } from "@/lib/server/messaging/auto";
import { ENTRY_KINDS, type EntryKind } from "@/lib/admin/booking-form";
import { fill, plural, staffDate, staffDateTime, staffMessages } from "@/lib/i18n/staff";
import { addDays, isoDay, parseDay } from "@/lib/admin/calendar";
import { canSeeBookingAmounts, canSeeGuestFlags, canWriteBookings } from "@/lib/admin/sections";
import { GuestFlagForm } from "@/components/admin/guest-flags/GuestFlagForms";
import { matchesForBooking } from "@/lib/server/admin/guest-flags";
import { getStaffBooking, staffToday } from "@/lib/server/admin/bookings";
import { recentAudit } from "@/lib/server/audit";
import { requireAdminPage } from "@/lib/server/authz";
import { staffHomeScope } from "@/lib/server/operations/supervision";
import { getStaffGuideLink } from "@/lib/server/guide/admin";
import { checkinSummary } from "@/lib/server/checkin/team";
import { getBookingTax } from "@/lib/server/declarations/tax";
import { getBookingFinance } from "@/lib/server/finance/bookings";
import { travelerSummary } from "@/lib/server/declarations/travelers";
import { guideLinkView } from "@/lib/server/guide/share";
import { ID_RE } from "@/lib/server/schemas";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Réservation");

export default function Page({ params, searchParams }: PageProps<"/admin/reservations/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requireAdminPage("/admin/reservations");
  const { user, organizationId } = access;
  const locale = user.locale ?? "fr";
  const t = staffMessages(locale);
  const bt = bookingTexts(t);
  const p = t.bookings.page;
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  // Another organization's booking is "not found", as an unknown one.
  // …and so is, for an agent, a booking of a home that is not one of theirs (their tasks, their portfolio).
  const b = ID_RE.test(id) ? await getStaffBooking(organizationId, id, canSeeBookingAmounts(user.role), await staffHomeScope(access)) : null;
  if (!b) notFound();
  const canWrite = canWriteBookings(user.role);
  const created = typeof sp.cree === "string" && (ENTRY_KINDS as readonly string[]).includes(sp.cree) ? (sp.cree as EntryKind) : null;
  const history = canWrite ? await recentAudit(organizationId, { targetId: b.id }) : [];
  // The guide link (ADMIN only: it opens the access codes during the stay). Owner blocks have none.
  const guideLink = canWrite && b.source !== "OWNER" ? await getStaffGuideLink(access, b.id) : null;
  const guide = guideLink ? await guideLinkView(guideLink, { name: b.guestName, phone: b.guestPhone, listingTitle: b.listingTitle }) : null;
  // Travellers' fiches (counts only, nothing decrypted here) and the taxe de séjour: associés only.
  const [declaration, tax, checkin] =
    canWrite && b.source !== "OWNER" ? await Promise.all([travelerSummary(organizationId, b.id), getBookingTax(organizationId, b.id), checkinSummary(organizationId, b.id)]) : [null, null, null];
  // The financial split (Lot 6): associés only, never for an owner block.
  const finance = canWrite && b.source !== "OWNER" ? await getBookingFinance(organizationId, b.id) : null;
  // Messagerie (Lot 8): the stay's automatic messages and its conversation, associés only.
  const autoMessages = canWrite && b.source !== "OWNER" ? await bookingAutoMessages(organizationId, b.id) : null;
  // Lot 9c: the internal list of guests with a problem — associés only, never an agent (nor an owner or a guest).
  const flagsVisible = canSeeGuestFlags(user.role) && b.source !== "OWNER";
  const flags = flagsVisible ? await matchesForBooking(access, b.id) : [];
  const editable = canWrite && b.status === "CONFIRMED" && parseDay(b.checkOut)! > staffToday();
  // The calendar opened a few days before the arrival.
  const calendarHref = `/admin/calendrier?du=${isoDay(addDays(parseDay(b.checkIn)!, -3))}`;

  return (
    <AdminPage
      title={bookingTitle(b, bt)}
      locale={locale}
      intro={
        <>
          <Link href="/admin/reservations" className="underline underline-offset-2">
            {t.titles["Réservations"]}
          </Link>{" "}
          · {b.listingTitle}
        </>
      }
    >
      <div className="space-y-5">
        {created && (
          <p role="status" className="flex items-center gap-2 rounded-lg border border-line bg-brand-tint p-4 font-medium text-brand-deep">
            <CheckCircle2 className="size-5 shrink-0" aria-hidden="true" />
            {p.created[created]}
          </p>
        )}
        {flags.length > 0 && (
          <section className="rounded-lg border-2 border-error bg-white p-4 md:p-6" aria-labelledby="flags-title" data-testid="guest-flag-warning">
            <h2 id="flags-title" className="flex items-center gap-2 text-title-s font-semibold text-error">
              <ShieldAlert className="size-5" aria-hidden="true" />
              {fill(p.flagged, { n: flags.length })}
            </h2>
            <p className="mt-1 text-caption text-ink-muted">{p.flaggedText}</p>
            <ul className="mt-3 space-y-2">
              {flags.map((f) => (
                <li key={f.id} className="rounded-md bg-[#fdecea] p-3">
                  <p className="font-semibold">
                    {fill(p.flagOn, { category: t.bookings.flagCategory[f.category], date: staffDate(f.incidentDate, locale) })}
                    {f.booking?.id === b.id && p.thisStay}
                  </p>
                  {f.note && <p className="mt-1 whitespace-pre-line">{f.note}</p>}
                  <p className="mt-1 text-caption text-ink-muted">
                    {fill(p.by, { name: f.authorName ?? p.formerPartner })}
                    {f.booking && f.booking.id !== b.id && (
                      <>
                        {" · "}
                        <Link href={`/admin/reservations/${f.booking.id}`} className="underline underline-offset-2">
                          {fill(p.stayOn, { date: staffDate(f.booking.checkIn, locale), listing: f.booking.listingTitle })}
                        </Link>
                      </>
                    )}
                  </p>
                </li>
              ))}
            </ul>
            <Link href="/admin/voyageurs-signales" className="mt-3 inline-block text-caption font-semibold underline underline-offset-2">
              {p.seeList}
            </Link>
          </section>
        )}
        <section className="rounded-lg border border-line bg-white p-4 md:p-6">
          <BookingDetail booking={b} t={bt} locale={locale} />
          <Link href={calendarHref} className="mt-5 inline-flex items-center gap-2 font-semibold underline underline-offset-2">
            <CalendarDays className="size-4" aria-hidden="true" />
            {p.seeCalendar}
          </Link>
        </section>
        {guide && <GuideLinkCard bookingId={b.id} view={guide} t={t.bookings.guide} locale={locale} />}
        {/* The cards of sections not translated yet stay in French (docs/I18N_EQUIPE.md). */}
        {declaration && (
          <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="declaration-title" data-testid="booking-declaration">
            <h2 id="declaration-title" className="text-title-s font-semibold">
              {p.travelersTitle}
            </h2>
            <p className="mt-1" data-testid="booking-travelers">
              {declaration.purge
                ? plural(p.purged, declaration.purge.travelerCount, locale)
                : declaration.travelers === 0
                  ? p.noFiche
                  : `${plural(p.fiches, declaration.travelers, locale)} (${plural(t.bookings.adults, declaration.adults, locale)}${declaration.minors ? `${locale === "ar" ? "، " : ", "}${plural(p.minors, declaration.minors, locale)}` : ""}) · ${declaration.declared === declaration.travelers ? p.declared : fill(p.toDeclare, { n: declaration.travelers - declaration.declared })}`}
            </p>
            {checkin && (
              <p className="mt-2 flex flex-wrap items-center gap-2" data-testid="booking-checkin">
                <span>{p.checkin}</span>
                <CheckinStatusBadge status={checkin.status} t={t.declarations.checkin.status} />
                {checkin.arrivalTime && <span>{fill(p.arrival, { time: checkin.arrivalTime })}</span>}
                {checkin.pendingFiches > 0 && <span className="font-semibold text-[#8a4b00]">{fill(p.pendingFiches, { n: checkin.pendingFiches })}</span>}
              </p>
            )}
            <Link href={`/admin/declarations/${b.id}`} className="mt-3 inline-flex h-11 items-center gap-2 rounded-sm border border-ink bg-white px-4 font-semibold hover:bg-surface-2">
              <IdCard className="size-4" aria-hidden="true" />
              {p.fichesLink}
            </Link>
            <h3 className="mb-2 mt-5 font-semibold">{p.tax}</h3>
            <TaxSummary bookingId={b.id} tax={tax} writable t={t.declarations} locale={locale} />
          </section>
        )}
        {autoMessages && (
          <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="messages-title" data-testid="booking-messages">
            <h2 id="messages-title" className="text-title-s font-semibold">
              {p.messagesTitle}
            </h2>
            {autoMessages.length === 0 ? (
              <p className="mt-1 text-ink-muted">{p.noAuto}</p>
            ) : (
              <ul className="mt-2 space-y-1 text-caption">
                {autoMessages.map((m) => (
                  <li key={m.id}>
                    <strong>{t.bookings.autoTrigger[m.trigger]}</strong> · {t.bookings.autoStatus[m.status]}
                    {m.status === "SCHEDULED" && fill(p.scheduledOn, { date: staffDateTime(m.scheduledAt, locale) })}
                    {m.status === "SKIPPED" && m.skippedReason && ` (${(t.bookings.skipReason as Record<string, string>)[m.skippedReason] ?? m.skippedReason})`}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3">
              <OpenConversationButton bookingId={b.id} label={t.messaging.panels.openConversation} />
            </div>
          </section>
        )}
        {finance && (
          <SplitCard bookingId={b.id} f={finance} source={b.source} locale={locale} />
        )}
        {flagsVisible && (
          <details className="rounded-lg border border-line bg-white p-4 md:p-6" data-testid="guest-flag-create">
            <summary className="cursor-pointer font-semibold">{p.flagSummary}</summary>
            <p className="my-3 text-caption text-ink-muted">{p.flagText}</p>
            <GuestFlagForm bookingId={b.id} today={isoDay(staffToday())} earliest={isoDay(parseDay(b.checkIn)!)} t={t.guestFlags.forms} categories={t.bookings.flagCategory} />
          </details>
        )}
        {editable && (
          <div className="grid gap-5 lg:grid-cols-2">
            <RescheduleForm bookingId={b.id} source={b.source} checkIn={b.checkIn} checkOut={b.checkOut} t={t.bookings.forms} />
            <CancelForm bookingId={b.id} source={b.source} t={t.bookings.forms} />
          </div>
        )}
        {canWrite && (
          <section aria-labelledby="history-title">
            <h2 id="history-title" className="mb-3 text-title-s font-semibold">
              {p.history}
            </h2>
            <AuditList entries={history} locale={locale} />
          </section>
        )}
      </div>
    </AdminPage>
  );
}
