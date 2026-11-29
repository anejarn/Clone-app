import { AlertTriangle, BrushCleaning, CalendarRange, CalendarSync, ClipboardList, ConciergeBell, FileClock, Home, IdCard, MailWarning, Send, ShieldAlert, Siren, Sparkles, Tag, TrendingUp, UserX, Wrench } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { Indicators } from "@/components/admin/dashboard/Indicators";
import { isoDay } from "@/lib/admin/calendar";
import { canSeeDashboardIndicators, canSeeGuestFlags } from "@/lib/admin/sections";
import { formatBps } from "@/lib/dashboard/metrics";
import { flaggedArrivals } from "@/lib/server/admin/guest-flags";
import { upsellConversion } from "@/lib/server/upsell/admin";
import { resolvePeriod } from "@/lib/dashboard/period";
import { ID_RE } from "@/lib/ids";
import { todayInTimeZone } from "@/lib/dates";
import { fill, plural, staffDate, staffDateTime, staffMad, staffMessages, staffMonth, staffNumber } from "@/lib/i18n/staff";
import { formatDateTime } from "@/lib/format";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { dashboardCounts, dashboardIndicators, expiringLicenses, lateCleanings, LICENSE_ALERT_DAYS } from "@/lib/server/admin/dashboard";
import { requireAdminPage } from "@/lib/server/authz";
import { urgentTickets } from "@/lib/server/operations/tickets";
import { undeclaredArrivals } from "@/lib/server/declarations/travelers";
import { syncAlerts } from "@/lib/server/channels/conflicts";
import { conciergeStats } from "@/lib/server/concierge/requests";
import { toSendCount } from "@/lib/server/messaging/auto";
import { TicketBadges } from "@/components/admin/tickets/TicketBadges";
import { ActionForm } from "@/components/quality/ActionForm";
import { regenerateSummaryAction } from "@/app/admin/parametres/ia/actions";
import { aiAvailability } from "@/lib/server/ai/settings";
import { todaySummary } from "@/lib/server/ai/summary";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Tableau de bord");

export default function Page({ searchParams }: PageProps<"/admin">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Dashboard searchParams={searchParams} />
    </Suspense>
  );
}

const DAY = 86_400_000;

async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requireAdminPage("/admin");
  const { user, organizationId } = access;
  const sp = await searchParams;
  const today = todayInTimeZone(MARRAKECH_TIMEZONE);
  const admin = user.role === "ADMIN";
  // Indicators (Lot 8b): the Finances section's roles (associés). Agents keep their day-to-day cards.
  const indicators = canSeeDashboardIndicators(user.role);
  const locale = user.locale ?? "fr";
  const t = staffMessages(locale);
  const tc = t.dashboard.cards;
  const tl = t.dashboard.links;
  const d = (day: Date) => staffDate(day, locale);
  const dt = (instant: Date) => staffDateTime(instant, locale);
  const mad = (cents: number) => staffMad(cents, locale);
  const bien = typeof sp.bien === "string" && ID_RE.test(sp.bien) ? sp.bien : null;
  const [counts, alerts, urgent, undeclared, sync, concierge, kpis, late, toSend, upsell, flagged, summary] = await Promise.all([
    dashboardCounts(organizationId, today),
    expiringLicenses(organizationId, today),
    urgentTickets(access),
    // Declarations are the associés' (no personal data here: counts, homes and the booking's guest name).
    admin ? undeclaredArrivals(organizationId, today, 5) : null,
    // Calendar synchronisation (Lot 7): associés only.
    admin ? syncAlerts(organizationId) : null,
    // Conciergerie (Lot 4b): requests and margins are the associés'.
    admin ? conciergeStats(organizationId, today) : null,
    indicators ? dashboardIndicators(organizationId, resolvePeriod(sp, isoDay(today)), bien) : null,
    // Late cleanings and messages waiting in « À envoyer » (Lot 8b): Opérations and Messagerie are the associés'.
    admin ? lateCleanings(organizationId) : null,
    admin ? toSendCount(organizationId) : null,
    // Lot 9b: the proposals of the last 30 days and what they brought (associés: margins).
    admin ? upsellConversion(organizationId, 30) : null,
    // Lot 9c: coming stays of a guest of the internal list (associés only).
    canSeeGuestFlags(user.role) ? flaggedArrivals(organizationId, today) : null,
    // Lot 13: the AI's daily summary (aggregated figures), associés only, when the organization turned it on.
    admin ? aiAvailability(organizationId, "dailySummary").then(async (a) => (a.ok ? { row: await todaySummary(organizationId, today) } : null)) : null,
  ]);

  const cards = [
    { label: tc.listings, value: counts.listings, icon: Home, testId: "count-listings", note: tc.listingsNote },
    { label: tc.upcoming, value: counts.upcomingBookings, icon: CalendarRange, testId: "count-upcoming", note: tc.upcomingNote },
    {
      label: tc.licenses,
      value: counts.licensesExpiring,
      icon: AlertTriangle,
      testId: "count-licenses",
      note: fill(tc.licensesNote, { days: LICENSE_ALERT_DAYS }),
      alert: counts.licensesExpiring > 0,
    },
    { label: tc.pending, value: counts.licensesPending, icon: FileClock, testId: "count-pending", note: tc.pendingNote },
    {
      label: tc.tasksToday,
      value: counts.tasksToday,
      icon: ClipboardList,
      testId: "count-tasks-today",
      note: tc.tasksTodayNote,
      href: user.role === "ADMIN" ? "/admin/operations?jours=1" : "/admin/mes-taches",
    },
    {
      label: tc.unassigned,
      value: counts.tasksUnassigned,
      icon: UserX,
      testId: "count-tasks-unassigned",
      note: tc.unassignedNote,
      alert: counts.tasksUnassigned > 0,
      href: user.role === "ADMIN" ? "/admin/operations?agent=aucun&jours=14" : undefined,
    },
    {
      label: tc.ticketsOpen,
      value: counts.ticketsOpen,
      icon: Wrench,
      testId: "count-tickets-open",
      note: tc.ticketsOpenNote,
      href: "/admin/pannes",
      linkLabel: tl.tickets,
    },
    {
      label: tc.ticketsUrgent,
      value: counts.ticketsUrgent,
      icon: Siren,
      testId: "count-tickets-urgent",
      note: tc.ticketsUrgentNote,
      alert: counts.ticketsUrgent > 0,
      href: "/admin/pannes?priorite=urgente",
      linkLabel: tl.tickets,
    },
    ...(late !== null
      ? [
          {
            label: tc.late,
            value: late.count,
            icon: BrushCleaning,
            testId: "count-late-cleanings",
            note: tc.lateNote,
            alert: late.count > 0,
            href: late.items.length ? `/admin/operations?type=menage&statut=a_faire&jours=14&du=${isoDay(late.items[0].scheduledDate)}` : "/admin/operations?type=menage&jours=7",
            linkLabel: tl.operations,
          },
        ]
      : []),
    ...(toSend !== null
      ? [
          {
            label: tc.toSend,
            value: toSend,
            icon: Send,
            testId: "count-messages-to-send",
            note: tc.toSendNote,
            alert: toSend > 0,
            href: "/admin/messagerie/a-envoyer",
            linkLabel: tl.toSend,
          },
        ]
      : []),
    ...(sync
      ? [
          {
            label: tc.sync,
            value: sync.openConflicts + sync.failing + sync.stale,
            icon: CalendarSync,
            testId: "count-sync-alerts",
            note: fill(tc.syncNote, { conflicts: sync.openConflicts, failing: sync.failing, stale: sync.stale }),
            alert: sync.openConflicts + sync.failing + sync.stale > 0,
            href: sync.openConflicts ? "/admin/synchronisation/conflits" : "/admin/synchronisation",
            linkLabel: tl.sync,
          },
          {
            label: tc.emails,
            value: sync.emailsPending,
            icon: MailWarning,
            testId: "count-booking-emails",
            note: tc.emailsNote,
            alert: sync.emailsPending > 0,
            href: "/admin/synchronisation/emails",
            linkLabel: tl.emails,
          },
          {
            label: tc.prices,
            value: sync.priceReminders,
            icon: Tag,
            testId: "count-price-reminders",
            note: tc.pricesNote,
            alert: sync.priceReminders > 0,
            href: "/admin/synchronisation/prix",
            linkLabel: tl.prices,
          },
        ]
      : []),
    ...(concierge
      ? [
          {
            label: tc.requests,
            value: concierge.newRequests,
            icon: ConciergeBell,
            testId: "count-service-requests",
            note: tc.requestsNote,
            alert: concierge.newRequests > 0,
            href: "/admin/conciergerie/demandes?statut=nouvelles",
            linkLabel: tl.requests,
          },
          ...(upsell
            ? [
                {
                  label: tc.upsell,
                  value: staffNumber(formatBps(upsell.total.conversionBps), locale),
                  icon: Sparkles,
                  testId: "upsell-conversion",
                  note: fill(tc.upsellNote, { sent: plural(tc.upsellSent, upsell.total.sent, locale), converted: upsell.total.converted, margin: mad(upsell.total.marginCents) }),
                  href: "/admin/conciergerie/propositions",
                  linkLabel: tl.proposals,
                },
              ]
            : []),
          {
            label: tc.margin,
            value: mad(concierge.monthMarginCents),
            icon: TrendingUp,
            testId: "concierge-margin-month",
            note: fill(tc.marginNote, { services: plural(tc.marginServices, concierge.monthRequests, locale), month: staffMonth(new Date(`${concierge.month}T00:00:00Z`), locale) }),
            href: "/admin/conciergerie/demandes?statut=toutes",
            linkLabel: tl.requests,
          },
        ]
      : []),
  ];

  return (
    <AdminPage title={t.nav["/admin"]} intro={fill(t.dashboard.hello, { name: user.name, date: d(today) })} locale={locale}>
      {summary && (
        <section className="mb-6 rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="ai-summary-title" data-testid="ai-daily-summary">
          <h2 id="ai-summary-title" className="mb-2 flex items-center gap-2 text-title-s font-semibold">
            <Sparkles className="size-5" aria-hidden="true" />
            {t.dashboard.summary.title}
            <span className="text-caption font-normal text-ink-muted">{t.dashboard.summary.hint}</span>
          </h2>
          {summary.row ? (
            <>
              <p className="whitespace-pre-line" data-testid="ai-daily-summary-text">
                {summary.row.text}
              </p>
              <p className="mt-2 text-caption text-ink-muted">
                {fill(t.dashboard.summary.written, { date: dt(summary.row.createdAt) })}
                {summary.row.emailedAt && t.dashboard.summary.emailed}
              </p>
            </>
          ) : (
            <p className="text-ink-muted">{t.dashboard.summary.notYet}</p>
          )}
          <div className="mt-3">
            <ActionForm action={regenerateSummaryAction} submit={summary.row ? t.dashboard.summary.rewrite : t.dashboard.summary.writeNow} variant="outline" testId="ai-summary-regenerate" />
          </div>
        </section>
      )}
      {kpis && <Indicators data={kpis} locale={locale} />}
      {kpis && (
        <h2 className="mb-3 text-title font-semibold" id="alerts-title">
          {t.dashboard.alertsTitle} <span className="text-body font-normal text-ink-muted">{t.dashboard.allHomes}</span>
        </h2>
      )}
      {urgent.length > 0 && (
        <section className="mb-6 rounded-lg border-2 border-error bg-white" aria-labelledby="urgent-title" data-testid="urgent-tickets">
          <h2 id="urgent-title" className="flex items-center gap-2 border-b border-line px-5 py-4 text-title-s font-semibold text-error">
            <Siren className="size-5" aria-hidden="true" />
            {t.dashboard.urgentTitle}
          </h2>
          <ul className="divide-y divide-line">
            {urgent.map((tk) => (
              <li key={tk.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <Link href={`/admin/pannes/${tk.id}`} className="font-semibold hover:underline">
                    {tk.title}
                  </Link>
                  <p className="truncate text-caption text-ink-muted">
                    {fill(t.dashboard.reportedOn, { listing: tk.listing.title, date: dt(new Date(tk.createdAt)) })}
                  </p>
                </div>
                <TicketBadges ticket={tk} locale={locale} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {flagged && flagged.length > 0 && (
        <section className="mb-6 rounded-lg border-2 border-error bg-white" aria-labelledby="flagged-title" data-testid="flagged-arrivals">
          <h2 id="flagged-title" className="flex items-center gap-2 border-b border-line px-5 py-4 text-title-s font-semibold text-error">
            <ShieldAlert className="size-5" aria-hidden="true" />
            {fill(t.dashboard.flaggedTitle, { n: flagged.length })}
          </h2>
          <ul className="divide-y divide-line">
            {flagged.map((f) => (
              <li key={f.bookingId} className="px-5 py-3">
                <Link href={`/admin/reservations/${f.bookingId}`} className="font-semibold hover:underline">
                  {f.guestName ?? t.common.guestNoName}
                </Link>
                <p className="truncate text-caption text-ink-muted">
                  {fill(t.dashboard.flaggedLine, { listing: f.listingTitle, date: d(f.checkIn) })}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {undeclared && undeclared.count > 0 && (
        <section className="mb-6 rounded-lg border-2 border-error bg-white" aria-labelledby="undeclared-title" data-testid="undeclared-alert">
          <h2 id="undeclared-title" className="flex items-center gap-2 border-b border-line px-5 py-4 text-title-s font-semibold text-error">
            <IdCard className="size-5" aria-hidden="true" />
            {fill(t.dashboard.undeclaredTitle, { n: undeclared.count })}
          </h2>
          <ul className="divide-y divide-line">
            {undeclared.items.map((u) => (
              <li key={u.bookingId} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <Link href={`/admin/declarations/${u.bookingId}`} className="font-semibold hover:underline">
                    {u.guestName ?? t.common.guestNoName}
                  </Link>
                  <p className="truncate text-caption text-ink-muted">
                    {fill(t.dashboard.undeclaredLine, { listing: u.listingTitle, date: d(new Date(`${u.checkIn}T00:00:00Z`)), state: u.travelers ? t.dashboard.undeclaredForms : t.dashboard.undeclaredNone })}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          <p className="border-t border-line px-5 py-3">
            <Link href="/admin/declarations" className="text-caption font-semibold underline underline-offset-2">
              {tl.declarations}
            </Link>
          </p>
        </section>
      )}
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((c) => (
          <li key={c.testId} data-testid={c.testId} className="rounded-lg border border-line bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="font-medium">{c.label}</p>
              <c.icon className={c.alert ? "size-5 text-error" : "size-5 text-brand"} aria-hidden="true" />
            </div>
            <p className={`mt-3 text-display font-semibold ${c.alert ? "text-error" : ""}`} data-value>
              {c.value}
            </p>
            <p className="mt-1 text-caption text-ink-muted">{c.note}</p>
            {c.href && (
              <Link href={c.href} className="mt-2 inline-block text-caption font-semibold underline underline-offset-2">
                {"linkLabel" in c ? c.linkLabel : tl.tasks}
              </Link>
            )}
          </li>
        ))}
      </ul>

      {late && late.items.length > 0 && (
        <section className="mt-8 rounded-lg border-2 border-error bg-white" aria-labelledby="late-title" data-testid="late-cleanings">
          <h2 id="late-title" className="flex items-center gap-2 border-b border-line px-5 py-4 text-title-s font-semibold text-error">
            <BrushCleaning className="size-5" aria-hidden="true" />
            {fill(t.dashboard.lateTitle, { n: late.count })}
          </h2>
          <ul className="divide-y divide-line">
            {late.items.map((lt) => (
              <li key={lt.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between" data-testid="late-cleaning">
                <div className="min-w-0">
                  <Link href={`/admin/operations/${lt.id}`} className="font-semibold hover:underline">
                    {lt.listingTitle}
                  </Link>
                  <p className="truncate text-caption text-ink-muted">
                    {fill(t.dashboard.lateLine, { date: d(lt.scheduledDate), time: formatDateTime(lt.endsAt).slice(-5), status: lt.status === "IN_PROGRESS" ? t.dashboard.lateInProgress : t.dashboard.lateTodo, agent: lt.assigneeName ?? t.dashboard.noAgent })}
                  </p>
                </div>
                <p className={`shrink-0 text-body ${lt.imminent ? "font-semibold text-error" : ""}`}>
                  {lt.nextArrival ? fill(t.dashboard.nextArrival, { date: d(lt.nextArrival) }) : t.dashboard.noArrival}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-8 rounded-lg border border-line bg-white" aria-labelledby="licenses-title">
        <h2 id="licenses-title" className="border-b border-line px-5 py-4 text-title-s font-semibold">
          {t.dashboard.licensesTitle}
        </h2>
        {alerts.length === 0 ? (
          <p className="px-5 py-4 text-ink-muted">{fill(t.dashboard.noLicenses, { days: LICENSE_ALERT_DAYS })}</p>
        ) : (
          <ul className="divide-y divide-line" data-testid="license-alerts">
            {alerts.map((a) => {
              const days = Math.round((a.licenseExpiresAt.getTime() - today.getTime()) / DAY);
              const expired = days < 0;
              return (
                <li key={a.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{a.title}</p>
                    <p className="text-caption text-ink-muted">{a.licenseNumber ?? t.dashboard.unknownNumber}</p>
                  </div>
                  <p className={`shrink-0 text-body ${expired ? "font-semibold text-error" : ""}`}>
                    {expired
                      ? fill(t.dashboard.expired, { date: d(a.licenseExpiresAt) })
                      : fill(t.dashboard.expires, { date: d(a.licenseExpiresAt), when: days === 0 ? t.common.today : fill(t.dashboard.inDays, { days: plural(t.common.days, days, locale) }) })}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>

    </AdminPage>
  );
}
