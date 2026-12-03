import type { Role } from "@/lib/generated/prisma/enums";

/**
 * The back-office (/admin) and who may open each part. One list for the navigation and for access control: every
 * page calls requireAdminPage(href) (lib/server/authz.ts), which reads the roles from here, and the integration
 * tests check every entry for every role. ADMIN = associé (everything); AGENT = agent terrain (day-to-day parts only).
 */
export type StaffRole = Extract<Role, "ADMIN" | "AGENT">;

export const STAFF_ROLES: readonly StaffRole[] = ["ADMIN", "AGENT"];

export interface AdminSection {
  href: AdminPath;
  label: string;
  roles: readonly StaffRole[];
  /** False while the section is a "Bientôt" placeholder (later Lot 2 items). */
  ready: boolean;
  /** Shown in the sidebar. The security page is reached from the account box instead. */
  nav: boolean;
}

export type AdminPath =
  | "/admin"
  | "/admin/biens"
  | "/admin/reservations"
  | "/admin/reservations/nouvelle"
  | "/admin/calendrier"
  | "/admin/synchronisation"
  | "/admin/operations"
  | "/admin/mes-taches"
  | "/admin/ma-journee"
  | "/admin/supervision"
  | "/admin/taches-libres"
  | "/admin/pannes"
  | "/admin/inspections"
  | "/admin/stocks"
  | "/admin/qualite"
  | "/admin/declarations"
  | "/admin/prix"
  | "/admin/revenus"
  | "/admin/site"
  | "/admin/conciergerie"
  | "/admin/conciergerie/gestion"
  | "/admin/conciergerie/demandes"
  | "/admin/conciergerie/propositions"
  | "/admin/messagerie"
  | "/admin/avis"
  | "/admin/voyageurs-signales"
  | "/admin/finances"
  | "/admin/paiements"
  | "/admin/syndic"
  | "/admin/syndic/tickets"
  | "/admin/rondes"
  | "/admin/services-residents"
  | "/admin/utilisateurs"
  | "/admin/parametres"
  | "/admin/securite";

export const ADMIN_SECTIONS: readonly AdminSection[] = [
  { href: "/admin", label: "Tableau de bord", roles: ["ADMIN", "AGENT"], ready: true, nav: true },
  { href: "/admin/biens", label: "Biens", roles: ["ADMIN"], ready: true, nav: true },
  { href: "/admin/reservations", label: "Réservations", roles: ["ADMIN", "AGENT"], ready: true, nav: true },
  // Typing a booking or an owner block by hand, changing its dates, cancelling it: associés only (BOOKING_ENTRY_PATH).
  { href: "/admin/reservations/nouvelle", label: "Nouvelle saisie", roles: ["ADMIN"], ready: true, nav: false },
  { href: "/admin/calendrier", label: "Calendrier", roles: ["ADMIN", "AGENT"], ready: true, nav: true },
  // Calendar synchronisation with the platforms (Lot 7): feeds' health, journal, double-booking conflicts. Associés only.
  { href: "/admin/synchronisation", label: "Synchronisation", roles: ["ADMIN"], ready: true, nav: true },
  // Field tasks: every task of the organization, assignment, times, manual tasks (associés).
  { href: "/admin/operations", label: "Opérations", roles: ["ADMIN"], ready: true, nav: true },
  // The tasks assigned to the person signed in (agents: theirs only), check-lists and photos, on a phone.
  { href: "/admin/mes-taches", label: "Mes tâches", roles: ["ADMIN", "AGENT"], ready: true, nav: true },
  // Today's and tomorrow's tasks of the person signed in, installable on a phone and usable offline (PWA).
  { href: "/admin/ma-journee", label: "Ma journée", roles: ["ADMIN", "AGENT"], ready: true, nav: true },
  // Supervision: every task of the homes a supervisor is entrusted with (supervised_listings) — who does it, their
  // contact details, progress — and their assignment. An agent with no portfolio is told so; associés see every home.
  { href: "/admin/supervision", label: "Supervision", roles: ["ADMIN", "AGENT"], ready: true, nav: true },
  // The free tasks (nobody assigned) of the coming days: an agent takes the ones they can do.
  { href: "/admin/taches-libres", label: "Tâches à prendre", roles: ["ADMIN", "AGENT"], ready: true, nav: true },
  // Breakdown reports: associés see and manage them all; agents report and follow theirs (reported or assigned).
  { href: "/admin/pannes", label: "Pannes", roles: ["ADMIN", "AGENT"], ready: true, nav: true },
  // Lot 11: inspections with reference photos (agents do theirs; the random spot-check is drawn by an associé) and the
  // stocks of consumables (the team counts them; associés manage the items).
  { href: "/admin/inspections", label: "Inspections", roles: ["ADMIN", "AGENT"], ready: true, nav: true },
  { href: "/admin/stocks", label: "Stocks", roles: ["ADMIN", "AGENT"], ready: true, nav: true },
  // Lot 11: quality and mandates — scores and alerts, each home's rooms, maintenance plans, stock items, mandate,
  // compliance certificate; owners' approvals and terminations; the parameters. Associés only.
  { href: "/admin/qualite", label: "Qualité", roles: ["ADMIN"], ready: true, nav: true },
  // Travellers' identity documents (fiches de police), DGSN export, taxe de séjour report: associés only. Agents record
  // the fiches of their own check-in from the task's page (Mes tâches), never here.
  { href: "/admin/declarations", label: "Déclarations", roles: ["ADMIN"], ready: true, nav: true },
  { href: "/admin/prix", label: "Prix", roles: ["ADMIN"], ready: true, nav: true },
  // Lot 12, gestion des revenus: floor / ceiling, events, suggestions to validate, automatic mode, monthly report.
  // Associés only (prices commit Sigma and the owners).
  { href: "/admin/revenus", label: "Revenus", roles: ["ADMIN"], ready: true, nav: true },
  // V2-3, site de réservation directe: promo codes for loyal guests, the neighbourhood pages' texts (SEO). Associés only.
  { href: "/admin/site", label: "Site direct", roles: ["ADMIN"], ready: true, nav: true },
  // Conciergerie (Lot 4b): the catalogue of services. Agents read it with sale prices only (no partner price, margin
  // or partner contact); partners and services are managed by associés (CONCIERGE_MANAGE_PATH).
  { href: "/admin/conciergerie", label: "Conciergerie", roles: ["ADMIN", "AGENT"], ready: true, nav: true },
  { href: "/admin/conciergerie/gestion", label: "Partenaires et services", roles: ["ADMIN"], ready: true, nav: false },
  // Guests' requests from the welcome guide: sent to the partner, followed, paid on the spot. Associés only.
  { href: "/admin/conciergerie/demandes", label: "Demandes de services", roles: ["ADMIN"], ready: true, nav: true },
  // « Ventes au bon moment » (Lot 9b): service proposals by moment of the stay, their settings and conversion. Associés.
  { href: "/admin/conciergerie/propositions", label: "Ventes au bon moment", roles: ["ADMIN"], ready: true, nav: false },
  // Messagerie (Lot 8): the unified inbox (WhatsApp, e-mail, the platforms' messages received by e-mail), the messages
  // to send by hand, the templates and automatic messages. Associés only in V1: guests' messages carry personal data and
  // the replies commit Sigma; agents keep their tasks (giving them the conversations of their own stays is for later).
  { href: "/admin/messagerie", label: "Messagerie", roles: ["ADMIN"], ready: true, nav: true },
  // Reviews (Lot 9b): the site's, the guests' from the guide, the platforms' typed in; the team's replies. Associés.
  { href: "/admin/avis", label: "Avis", roles: ["ADMIN"], ready: true, nav: true },
  // The internal list of guests with a problem (Lot 9c, loi 09-08): associés only, never agents, owners or guests.
  { href: "/admin/voyageurs-signales", label: "Voyageurs signalés", roles: ["ADMIN"], ready: true, nav: true },
  // Finances (Lot 6): split of every booking, expenses and receipts, monthly overview by home and owner, closing,
  // journal and accounting export. Associés only (agents never see an amount).
  { href: "/admin/finances", label: "Finances", roles: ["ADMIN"], ready: true, nav: true },
  // V2-1, paiement en ligne: payments of direct bookings, conciergerie and residents' services, refunds, reconciliation
  // with the journal, parameters. Associés only (amounts, refunds).
  { href: "/admin/paiements", label: "Paiements", roles: ["ADMIN"], ready: true, nav: true },
  // V2-5, syndic de copropriété: copropriétés, lots and tantièmes, budgets, calls, payments, invoices, assemblies — the
  // copropriétés' accounts, kept apart from Sigma's finances. Associés only. The common-area tickets: associés see them
  // all, an agent those assigned to them.
  { href: "/admin/syndic", label: "Syndic", roles: ["ADMIN"], ready: true, nav: true },
  { href: "/admin/syndic/tickets", label: "Parties communes", roles: ["ADMIN", "AGENT"], ready: true, nav: true },
  // Rondes de sécurité: the guards (agents) scan the checkpoints of the residences; associés manage the points and
  // read the journal from each copropriété's « Rondes » tab.
  { href: "/admin/rondes", label: "Rondes", roles: ["ADMIN", "AGENT"], ready: true, nav: true },
  // V2-6, services aux résidents: requests of the copropriétés' residents (maintenance on devis, gas, cleaning, remote
  // monitoring), devis, scheduling (an agent's task or a partner), payments, the catalogue and its parameters, the
  // monitoring plans. Associés only (amounts and margins); agents do the jobs from their tasks (Mes tâches).
  { href: "/admin/services-residents", label: "Services résidents", roles: ["ADMIN"], ready: true, nav: true },
  { href: "/admin/utilisateurs", label: "Utilisateurs", roles: ["ADMIN"], ready: true, nav: true },
  // Organization settings: taxe de séjour rates and exemptions, retention of identity data.
  { href: "/admin/parametres", label: "Paramètres", roles: ["ADMIN"], ready: true, nav: true },
  // Double authentification: the one page a staff member can open before enrolling.
  { href: "/admin/securite", label: "Sécurité du compte", roles: ["ADMIN", "AGENT"], ready: true, nav: false },
];

/**
 * The section whose roles may write bookings (create, change dates, cancel, owner blocks): every booking action
 * calls requireAdminAction(BOOKING_ENTRY_PATH). Agents read the calendar and the bookings, without amounts.
 */
export const BOOKING_ENTRY_PATH: AdminPath = "/admin/reservations/nouvelle";

/** Booking amounts (nightly price, cleaning, total) are for associés only; agents see dates, guests and contacts. */
export function canSeeBookingAmounts(role: Role): boolean {
  return role === "ADMIN";
}

/** Whether a role may write bookings (BOOKING_ENTRY_PATH's roles). */
export function canWriteBookings(role: Role): boolean {
  return (adminSection(BOOKING_ENTRY_PATH).roles as readonly Role[]).includes(role);
}

/** Field tasks: the associés' view of every task, and the page where a task is done (check-list, photos). */
export const OPERATIONS_PATH: AdminPath = "/admin/operations";
export const MY_TASKS_PATH: AdminPath = "/admin/mes-taches";
export const MY_DAY_PATH: AdminPath = "/admin/ma-journee";
export const SUPERVISION_PATH: AdminPath = "/admin/supervision";
export const FREE_TASKS_PATH: AdminPath = "/admin/taches-libres";
export const TICKETS_PATH: AdminPath = "/admin/pannes";
/** Lot 11. */
export const INSPECTIONS_PATH: AdminPath = "/admin/inspections";
export const STOCKS_PATH: AdminPath = "/admin/stocks";
export const QUALITY_PATH: AdminPath = "/admin/qualite";

/** V2-1: every payments action (refund, parameters) checks the roles of this section (associés). */
export const PAYMENTS_PATH: AdminPath = "/admin/paiements";

/** Lot 12: every revenue-management action checks the roles of this section (associés). */
export const REVENUE_PATH: AdminPath = "/admin/revenus";
/** V2-3: promo codes and neighbourhood pages of the direct site (associés). */
export const DIRECT_SITE_PATH: AdminPath = "/admin/site";
export const DECLARATIONS_PATH: AdminPath = "/admin/declarations";
export const SETTINGS_PATH: AdminPath = "/admin/parametres";
/** Synchronisation with the platforms: « Synchroniser maintenant », conflicts (Lot 7). */
export const SYNC_PATH: AdminPath = "/admin/synchronisation";

/** V2-5: the syndic (associés) and the common-area tickets (associés and the agents they are assigned to). */
export const SYNDIC_PATH: AdminPath = "/admin/syndic";
export const SYNDIC_TICKETS_PATH: AdminPath = "/admin/syndic/tickets";
/** Security rounds: the guards' page (associés and agents). */
export const ROUNDS_PATH: AdminPath = "/admin/rondes";

/** V2-6: the residents' services (associés). */
export const RESIDENT_SERVICES_PATH: AdminPath = "/admin/services-residents";

/** Finances (Lot 6): every page, action and export of the section, and a booking's split on its page. */
export const FINANCES_PATH: AdminPath = "/admin/finances";

/**
 * The dashboard's indicators (Lot 8b: occupancy, ADR, RevPAR, revenue by source and by home, reviews) are figures of
 * the finances: on /admin they are shown to the roles of the Finances section only (associés), and their API
 * (/api/admin/dashboard/indicateurs) checks those roles. Agents keep their day-to-day cards; owners have their portal.
 */
export const DASHBOARD_INDICATORS_PATH: AdminPath = FINANCES_PATH;

export function canSeeDashboardIndicators(role: Role): boolean {
  return (adminSection(DASHBOARD_INDICATORS_PATH).roles as readonly Role[]).includes(role);
}

/** Conciergerie (Lot 4b): the catalogue (read), its management (partners, services) and the guests' requests. */
export const CONCIERGE_PATH: AdminPath = "/admin/conciergerie";
export const CONCIERGE_MANAGE_PATH: AdminPath = "/admin/conciergerie/gestion";
export const CONCIERGE_REQUESTS_PATH: AdminPath = "/admin/conciergerie/demandes";

/** Messagerie (Lot 8): inbox, « À envoyer », templates. */
export const MESSAGING_PATH: AdminPath = "/admin/messagerie";

/** Lot 9b: « ventes au bon moment » (settings, conversion) and reviews (list, replies, platform reviews typed in). */
export const UPSELL_PATH: AdminPath = "/admin/conciergerie/propositions";
export const REVIEWS_PATH: AdminPath = "/admin/avis";

/**
 * Lot 9c: the internal list of guests with a problem. Its roles also decide who sees the warning on a booking's page
 * and on the dashboard (canSeeGuestFlags): associés only.
 */
export const GUEST_FLAGS_PATH: AdminPath = "/admin/voyageurs-signales";

export function canSeeGuestFlags(role: Role): boolean {
  return (adminSection(GUEST_FLAGS_PATH).roles as readonly Role[]).includes(role);
}

/** Associés see and work on every task of the organization; an agent only on the tasks assigned to them. */
export function canSeeAllTasks(role: Role): boolean {
  return role === "ADMIN";
}

/** Where a staff member without double authentification is sent. */
export const TWO_FACTOR_SETUP_PATH: AdminPath = "/admin/securite";

export function adminSection(href: AdminPath): AdminSection {
  const s = ADMIN_SECTIONS.find((x) => x.href === href);
  if (!s) throw new Error(`Unknown admin section ${href}`);
  return s;
}

/** The sidebar entries a role sees. */
export function navFor(role: StaffRole): AdminSection[] {
  return ADMIN_SECTIONS.filter((s) => s.nav && s.roles.includes(role));
}
