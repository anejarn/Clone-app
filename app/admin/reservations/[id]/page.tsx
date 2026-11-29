import { CalendarDays, CheckCircle2, IdCard, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { CancelForm, RescheduleForm } from "@/components/admin/bookings/BookingActions";
import { BookingDetail, bookingTitle } from "@/components/admin/bookings/BookingDetail";
import { GuideLinkCard } from "@/components/admin/guide/GuideForms";
import { CheckinStatusBadge } from "@/components/admin/declarations/CheckinCard";
import { TaxSummary } from "@/components/admin/declarations/TaxSummary";
import { SplitCard } from "@/components/admin/finances/FinanceViews";
import { AuditList } from "@/components/admin/users/AuditList";
import { OpenConversationButton } from "@/components/admin/messaging/MessagingPanels";
import { AUTO_STATUS_LABEL, SKIP_REASON_LABEL, TRIGGER_LABEL } from "@/lib/messaging/labels";
import { bookingAutoMessages } from "@/lib/server/messaging/auto";
import { formatDateTime } from "@/lib/format";
import { ENTRY_KIND_LABEL, ENTRY_KINDS, type EntryKind } from "@/lib/admin/booking-form";
import { addDays, isoDay, parseDay } from "@/lib/admin/calendar";
import { canSeeBookingAmounts, canSeeGuestFlags, canWriteBookings } from "@/lib/admin/sections";
import { GuestFlagForm } from "@/components/admin/guest-flags/GuestFlagForms";
import { formatDate } from "@/lib/format";
import { GUEST_FLAG_CATEGORY_LABEL } from "@/lib/guest-flags/form";
import { matchesForBooking } from "@/lib/server/admin/guest-flags";
import { getStaffBooking, staffToday } from "@/lib/server/admin/bookings";
import { recentAudit } from "@/lib/server/audit";
import { requireAdminPage } from "@/lib/server/authz";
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
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  // Another organization's booking is "not found", as an unknown one.
  const b = ID_RE.test(id) ? await getStaffBooking(organizationId, id, canSeeBookingAmounts(user.role)) : null;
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
      title={bookingTitle(b)}
      intro={
        <>
          <Link href="/admin/reservations" className="underline underline-offset-2">
            Réservations
          </Link>{" "}
          · {b.listingTitle}
        </>
      }
    >
      <div className="space-y-5">
        {created && (
          <p role="status" className="flex items-center gap-2 rounded-lg border border-line bg-brand-tint p-4 font-medium text-brand-deep">
            <CheckCircle2 className="size-5 shrink-0" aria-hidden="true" />
            {ENTRY_KIND_LABEL[created]} enregistré{created === "blocage" ? "" : "e"} : les dates sont bloquées.
          </p>
        )}
        {flags.length > 0 && (
          <section className="rounded-lg border-2 border-error bg-white p-4 md:p-6" aria-labelledby="flags-title" data-testid="guest-flag-warning">
            <h2 id="flags-title" className="flex items-center gap-2 text-title-s font-semibold text-error">
              <ShieldAlert className="size-5" aria-hidden="true" />
              Voyageur signalé ({flags.length})
            </h2>
            <p className="mt-1 text-caption text-ink-muted">Même e-mail ou même téléphone qu&apos;une inscription de la liste interne (associés seulement).</p>
            <ul className="mt-3 space-y-2">
              {flags.map((f) => (
                <li key={f.id} className="rounded-md bg-[#fdecea] p-3">
                  <p className="font-semibold">
                    {GUEST_FLAG_CATEGORY_LABEL[f.category]} · le {formatDate(f.incidentDate)}
                    {f.booking?.id === b.id && " · ce séjour"}
                  </p>
                  {f.note && <p className="mt-1 whitespace-pre-line">{f.note}</p>}
                  <p className="mt-1 text-caption text-ink-muted">
                    Par {f.authorName ?? "un ancien associé"}
                    {f.booking && f.booking.id !== b.id && (
                      <>
                        {" · "}
                        <Link href={`/admin/reservations/${f.booking.id}`} className="underline underline-offset-2">
                          séjour du {formatDate(f.booking.checkIn)} ({f.booking.listingTitle})
                        </Link>
                      </>
                    )}
                  </p>
                </li>
              ))}
            </ul>
            <Link href="/admin/voyageurs-signales" className="mt-3 inline-block text-caption font-semibold underline underline-offset-2">
              Voir la liste interne
            </Link>
          </section>
        )}
        <section className="rounded-lg border border-line bg-white p-4 md:p-6">
          <BookingDetail booking={b} />
          <Link href={calendarHref} className="mt-5 inline-flex items-center gap-2 font-semibold underline underline-offset-2">
            <CalendarDays className="size-4" aria-hidden="true" />
            Voir dans le calendrier
          </Link>
        </section>
        {guide && <GuideLinkCard bookingId={b.id} view={guide} />}
        {declaration && (
          <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="declaration-title" data-testid="booking-declaration">
            <h2 id="declaration-title" className="text-title-s font-semibold">
              Voyageurs et taxe de séjour
            </h2>
            <p className="mt-1" data-testid="booking-travelers">
              {declaration.purge
                ? `Données d'identité supprimées automatiquement (${declaration.purge.travelerCount} voyageur${declaration.purge.travelerCount > 1 ? "s" : ""}).`
                : declaration.travelers === 0
                  ? "Aucune fiche voyageur enregistrée."
                  : `${declaration.travelers} fiche${declaration.travelers > 1 ? "s" : ""} voyageur (${declaration.adults} adulte${declaration.adults > 1 ? "s" : ""}${declaration.minors ? `, ${declaration.minors} mineur${declaration.minors > 1 ? "s" : ""}` : ""}) · ${declaration.declared === declaration.travelers ? "déclarées" : `${declaration.travelers - declaration.declared} à déclarer`}`}
            </p>
            {checkin && (
              <p className="mt-2 flex flex-wrap items-center gap-2" data-testid="booking-checkin">
                <span>Enregistrement en ligne :</span>
                <CheckinStatusBadge status={checkin.status} />
                {checkin.arrivalTime && <span>arrivée estimée vers {checkin.arrivalTime}</span>}
                {checkin.pendingFiches > 0 && <span className="font-semibold text-[#8a4b00]">{checkin.pendingFiches} fiche(s) à vérifier</span>}
              </p>
            )}
            <Link href={`/admin/declarations/${b.id}`} className="mt-3 inline-flex h-11 items-center gap-2 rounded-sm border border-ink bg-white px-4 font-semibold hover:bg-surface-2">
              <IdCard className="size-4" aria-hidden="true" />
              Fiches voyageurs
            </Link>
            <h3 className="mb-2 mt-5 font-semibold">Taxe de séjour</h3>
            <TaxSummary bookingId={b.id} tax={tax} writable />
          </section>
        )}
        {autoMessages && (
          <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="messages-title" data-testid="booking-messages">
            <h2 id="messages-title" className="text-title-s font-semibold">
              Messages au voyageur
            </h2>
            {autoMessages.length === 0 ? (
              <p className="mt-1 text-ink-muted">Aucun message automatique pour ce séjour.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-caption">
                {autoMessages.map((m) => (
                  <li key={m.id}>
                    <strong>{TRIGGER_LABEL[m.trigger]}</strong> · {AUTO_STATUS_LABEL[m.status]}
                    {m.status === "SCHEDULED" && ` le ${formatDateTime(m.scheduledAt)}`}
                    {m.status === "SKIPPED" && m.skippedReason && ` (${SKIP_REASON_LABEL[m.skippedReason] ?? m.skippedReason})`}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3">
              <OpenConversationButton bookingId={b.id} />
            </div>
          </section>
        )}
        {finance && <SplitCard bookingId={b.id} f={finance} source={b.source} />}
        {flagsVisible && (
          <details className="rounded-lg border border-line bg-white p-4 md:p-6" data-testid="guest-flag-create">
            <summary className="cursor-pointer font-semibold">Signaler ce voyageur (liste interne)</summary>
            <p className="my-3 text-caption text-ink-muted">
              Seulement pour un fait grave et vérifiable (impayé, dégâts, fête non autorisée…). L&apos;inscription n&apos;est visible que des associés ; elle est effacée automatiquement après la
              durée de conservation. Texte d&apos;information loi 09-08 provisoire : voir Voyageurs signalés.
            </p>
            <GuestFlagForm bookingId={b.id} today={isoDay(staffToday())} earliest={isoDay(parseDay(b.checkIn)!)} />
          </details>
        )}
        {editable && (
          <div className="grid gap-5 lg:grid-cols-2">
            <RescheduleForm bookingId={b.id} source={b.source} checkIn={b.checkIn} checkOut={b.checkOut} />
            <CancelForm bookingId={b.id} source={b.source} />
          </div>
        )}
        {canWrite && (
          <section aria-labelledby="history-title">
            <h2 id="history-title" className="mb-3 text-title-s font-semibold">
              Historique
            </h2>
            <AuditList entries={history} />
          </section>
        )}
      </div>
    </AdminPage>
  );
}
