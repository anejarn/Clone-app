import { AlertTriangle, BrushCleaning, CalendarRange, CalendarSync, ClipboardList, ConciergeBell, FileClock, Home, IdCard, MailWarning, Send, ShieldAlert, Siren, Sparkles, Tag, TrendingUp, UserX, Wrench } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";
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
import { formatDate, formatDateTime, formatMad, pluralize } from "@/lib/format";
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

export const metadata: Metadata = { title: "Tableau de bord" };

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
    { label: "Biens", value: counts.listings, icon: Home, testId: "count-listings", note: "logements gérés" },
    { label: "Réservations à venir", value: counts.upcomingBookings, icon: CalendarRange, testId: "count-upcoming", note: "arrivées à partir d'aujourd'hui, toutes sources" },
    {
      label: "Autorisations 80-14",
      value: counts.licensesExpiring,
      icon: AlertTriangle,
      testId: "count-licenses",
      note: `expirées ou expirant sous ${LICENSE_ALERT_DAYS} jours`,
      alert: counts.licensesExpiring > 0,
    },
    { label: "Autorisations en attente", value: counts.licensesPending, icon: FileClock, testId: "count-pending", note: "biens sans numéro d'autorisation" },
    {
      label: "Tâches du jour",
      value: counts.tasksToday,
      icon: ClipboardList,
      testId: "count-tasks-today",
      note: "ménages, linge, accueils et autres",
      href: user.role === "ADMIN" ? "/admin/operations?jours=1" : "/admin/mes-taches",
    },
    {
      label: "Tâches non affectées",
      value: counts.tasksUnassigned,
      icon: UserX,
      testId: "count-tasks-unassigned",
      note: "à partir d'aujourd'hui, sans agent",
      alert: counts.tasksUnassigned > 0,
      href: user.role === "ADMIN" ? "/admin/operations?agent=aucun&jours=14" : undefined,
    },
    {
      label: "Pannes à traiter",
      value: counts.ticketsOpen,
      icon: Wrench,
      testId: "count-tickets-open",
      note: "signalées, en cours ou en attente",
      href: "/admin/pannes",
      linkLabel: "Voir les pannes",
    },
    {
      label: "Pannes urgentes",
      value: counts.ticketsUrgent,
      icon: Siren,
      testId: "count-tickets-urgent",
      note: "à traiter en priorité",
      alert: counts.ticketsUrgent > 0,
      href: "/admin/pannes?priorite=urgente",
      linkLabel: "Voir les pannes",
    },
    ...(late !== null
      ? [
          {
            label: "Ménages en retard",
            value: late.count,
            icon: BrushCleaning,
            testId: "count-late-cleanings",
            note: "créneau passé, ménage pas encore fait",
            alert: late.count > 0,
            href: late.items.length ? `/admin/operations?type=menage&statut=a_faire&jours=14&du=${isoDay(late.items[0].scheduledDate)}` : "/admin/operations?type=menage&jours=7",
            linkLabel: "Voir les opérations",
          },
        ]
      : []),
    ...(toSend !== null
      ? [
          {
            label: "Messages à envoyer",
            value: toSend,
            icon: Send,
            testId: "count-messages-to-send",
            note: "messages préparés qui attendent un envoi à la main (ou en échec)",
            alert: toSend > 0,
            href: "/admin/messagerie/a-envoyer",
            linkLabel: "Voir « À envoyer »",
          },
        ]
      : []),
    ...(sync
      ? [
          {
            label: "Synchronisation des calendriers",
            value: sync.openConflicts + sync.failing + sync.stale,
            icon: CalendarSync,
            testId: "count-sync-alerts",
            note: `${sync.openConflicts} conflit(s) · ${sync.failing} en erreur · ${sync.stale} non lu(s) depuis plus d'une heure`,
            alert: sync.openConflicts + sync.failing + sync.stale > 0,
            href: sync.openConflicts ? "/admin/synchronisation/conflits" : "/admin/synchronisation",
            linkLabel: "Voir la synchronisation",
          },
          {
            label: "E-mails de réservation à traiter",
            value: sync.emailsPending,
            icon: MailWarning,
            testId: "count-booking-emails",
            note: "non reconnus ou ambigus : les dates ne sont peut-être pas bloquées",
            alert: sync.emailsPending > 0,
            href: "/admin/synchronisation/emails",
            linkLabel: "Voir les e-mails",
          },
          {
            label: "Prix à reporter",
            value: sync.priceReminders,
            icon: Tag,
            testId: "count-price-reminders",
            note: "changements de prix à reporter sur les plateformes",
            alert: sync.priceReminders > 0,
            href: "/admin/synchronisation/prix",
            linkLabel: "Voir les prix",
          },
        ]
      : []),
    ...(concierge
      ? [
          {
            label: "Demandes de services",
            value: concierge.newRequests,
            icon: ConciergeBell,
            testId: "count-service-requests",
            note: "nouvelles demandes des voyageurs, à transmettre aux partenaires",
            alert: concierge.newRequests > 0,
            href: "/admin/conciergerie/demandes?statut=nouvelles",
            linkLabel: "Voir les demandes",
          },
          ...(upsell
            ? [
                {
                  label: "Ventes au bon moment (30 jours)",
                  value: formatBps(upsell.total.conversionBps),
                  icon: Sparkles,
                  testId: "upsell-conversion",
                  note: `${pluralize(upsell.total.sent, "proposition envoyée", "propositions envoyées")}, ${upsell.total.converted} suivie(s) d'une demande · ${formatMad(upsell.total.marginCents)} de marge confirmée`,
                  href: "/admin/conciergerie/propositions",
                  linkLabel: "Voir les propositions",
                },
              ]
            : []),
          {
            label: "Marge conciergerie du mois",
            value: formatMad(concierge.monthMarginCents),
            icon: TrendingUp,
            testId: "concierge-margin-month",
            note: `${pluralize(concierge.monthRequests, "service confirmé ou réalisé", "services confirmés ou réalisés")} en ${new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${concierge.month}T00:00:00Z`))}`,
            href: "/admin/conciergerie/demandes?statut=toutes",
            linkLabel: "Voir les demandes",
          },
        ]
      : []),
  ];

  return (
    <AdminPage title="Tableau de bord" intro={`Bonjour ${user.name}. Situation au ${formatDate(today)}.`}>
      {summary && (
        <section className="mb-6 rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="ai-summary-title" data-testid="ai-daily-summary">
          <h2 id="ai-summary-title" className="mb-2 flex items-center gap-2 text-title-s font-semibold">
            <Sparkles className="size-5" aria-hidden="true" />
            Résumé du jour
            <span className="text-caption font-normal text-ink-muted">(écrit par l&apos;IA à partir des chiffres de l&apos;application, à vérifier)</span>
          </h2>
          {summary.row ? (
            <>
              <p className="whitespace-pre-line" data-testid="ai-daily-summary-text">
                {summary.row.text}
              </p>
              <p className="mt-2 text-caption text-ink-muted">
                Écrit le {formatDateTime(summary.row.createdAt)}
                {summary.row.emailedAt && " · envoyé par e-mail aux associés"}
              </p>
            </>
          ) : (
            <p className="text-ink-muted">Pas encore écrit aujourd&apos;hui (le worker l&apos;écrit chaque matin vers 06:50).</p>
          )}
          <div className="mt-3">
            <ActionForm action={regenerateSummaryAction} submit={summary.row ? "Réécrire le résumé" : "Écrire le résumé maintenant"} variant="outline" testId="ai-summary-regenerate" />
          </div>
        </section>
      )}
      {kpis && <Indicators data={kpis} />}
      {kpis && (
        <h2 className="mb-3 text-title font-semibold" id="alerts-title">
          Alertes et suivi du jour <span className="text-body font-normal text-ink-muted">(tous les biens)</span>
        </h2>
      )}
      {urgent.length > 0 && (
        <section className="mb-6 rounded-lg border-2 border-error bg-white" aria-labelledby="urgent-title" data-testid="urgent-tickets">
          <h2 id="urgent-title" className="flex items-center gap-2 border-b border-line px-5 py-4 text-title-s font-semibold text-error">
            <Siren className="size-5" aria-hidden="true" />
            Pannes urgentes
          </h2>
          <ul className="divide-y divide-line">
            {urgent.map((t) => (
              <li key={t.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <Link href={`/admin/pannes/${t.id}`} className="font-semibold hover:underline">
                    {t.title}
                  </Link>
                  <p className="truncate text-caption text-ink-muted">
                    {t.listing.title} · signalée le {formatDateTime(new Date(t.createdAt))}
                  </p>
                </div>
                <TicketBadges ticket={t} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {flagged && flagged.length > 0 && (
        <section className="mb-6 rounded-lg border-2 border-error bg-white" aria-labelledby="flagged-title" data-testid="flagged-arrivals">
          <h2 id="flagged-title" className="flex items-center gap-2 border-b border-line px-5 py-4 text-title-s font-semibold text-error">
            <ShieldAlert className="size-5" aria-hidden="true" />
            Arrivées de voyageurs signalés ({flagged.length})
          </h2>
          <ul className="divide-y divide-line">
            {flagged.map((f) => (
              <li key={f.bookingId} className="px-5 py-3">
                <Link href={`/admin/reservations/${f.bookingId}`} className="font-semibold hover:underline">
                  {f.guestName ?? "Voyageur sans nom"}
                </Link>
                <p className="truncate text-caption text-ink-muted">
                  {f.listingTitle} · arrivée le {formatDate(f.checkIn)} · même e-mail ou téléphone qu&apos;une inscription de la liste interne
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
            Arrivées des dernières 24 h non déclarées ({undeclared.count})
          </h2>
          <ul className="divide-y divide-line">
            {undeclared.items.map((u) => (
              <li key={u.bookingId} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <Link href={`/admin/declarations/${u.bookingId}`} className="font-semibold hover:underline">
                    {u.guestName ?? "Voyageur sans nom"}
                  </Link>
                  <p className="truncate text-caption text-ink-muted">
                    {u.listingTitle} · arrivée le {formatDate(new Date(`${u.checkIn}T00:00:00Z`))} · {u.travelers ? "fiches non déclarées" : "aucune fiche voyageur"}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          <p className="border-t border-line px-5 py-3">
            <Link href="/admin/declarations" className="text-caption font-semibold underline underline-offset-2">
              Voir les déclarations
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
                {"linkLabel" in c ? c.linkLabel : "Voir les tâches"}
              </Link>
            )}
          </li>
        ))}
      </ul>

      {late && late.items.length > 0 && (
        <section className="mt-8 rounded-lg border-2 border-error bg-white" aria-labelledby="late-title" data-testid="late-cleanings">
          <h2 id="late-title" className="flex items-center gap-2 border-b border-line px-5 py-4 text-title-s font-semibold text-error">
            <BrushCleaning className="size-5" aria-hidden="true" />
            Ménages en retard ({late.count})
          </h2>
          <ul className="divide-y divide-line">
            {late.items.map((t) => (
              <li key={t.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between" data-testid="late-cleaning">
                <div className="min-w-0">
                  <Link href={`/admin/operations/${t.id}`} className="font-semibold hover:underline">
                    {t.listingTitle}
                  </Link>
                  <p className="truncate text-caption text-ink-muted">
                    Prévu le {formatDate(t.scheduledDate)}, à finir avant {formatDateTime(t.endsAt).slice(-5)} · {t.status === "IN_PROGRESS" ? "en cours" : "à faire"} · {t.assigneeName ?? "sans agent"}
                  </p>
                </div>
                <p className={`shrink-0 text-body ${t.imminent ? "font-semibold text-error" : ""}`}>
                  {t.nextArrival ? `Prochaine arrivée le ${formatDate(t.nextArrival)}` : "Aucune arrivée prévue sous 30 jours"}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-8 rounded-lg border border-line bg-white" aria-labelledby="licenses-title">
        <h2 id="licenses-title" className="border-b border-line px-5 py-4 text-title-s font-semibold">
          Autorisations loi 80-14 à renouveler
        </h2>
        {alerts.length === 0 ? (
          <p className="px-5 py-4 text-ink-muted">Aucune autorisation n&apos;expire dans les {LICENSE_ALERT_DAYS} prochains jours.</p>
        ) : (
          <ul className="divide-y divide-line" data-testid="license-alerts">
            {alerts.map((a) => {
              const days = Math.round((a.licenseExpiresAt.getTime() - today.getTime()) / DAY);
              const expired = days < 0;
              return (
                <li key={a.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{a.title}</p>
                    <p className="text-caption text-ink-muted">{a.licenseNumber ?? "Numéro inconnu"}</p>
                  </div>
                  <p className={`shrink-0 text-body ${expired ? "font-semibold text-error" : ""}`}>
                    {expired
                      ? `Expirée le ${formatDate(a.licenseExpiresAt)}`
                      : `Expire le ${formatDate(a.licenseExpiresAt)} (${days === 0 ? "aujourd'hui" : `dans ${pluralize(days, "jour", "jours")}`})`}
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
