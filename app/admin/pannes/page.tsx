import { Camera, Plus, UserRound } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { TicketBadges } from "@/components/admin/tickets/TicketBadges";
import { fill, plural, staffDateTime, staffMessages } from "@/lib/i18n/staff";
import { managesTickets, TICKET_CATEGORY_PARAM, TICKET_PRIORITY_PARAM, TICKET_STATUS_LABEL, TICKET_STATUS_PARAM } from "@/lib/operations/tickets";
import { requireAdminPage } from "@/lib/server/authz";
import { taskAssignees } from "@/lib/server/operations/tasks";
import { listTickets, ticketListings } from "@/lib/server/operations/tickets";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Pannes");

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const pick = <T extends Record<string, string>>(map: T, v: string): T[keyof T] | undefined => (Object.hasOwn(map, v) ? map[v as keyof T] : undefined);

/**
 * Breakdown reports. Associés: every ticket of the organization, with filters (status, priority, category, home,
 * assignee). Agents: the tickets they reported or are assigned to.
 */
export default function Page({ searchParams }: PageProps<"/admin/pannes">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Search> }) {
  const access = await requireAdminPage("/admin/pannes");
  const manage = managesTickets(access.user.role);
  const locale = access.user.locale ?? "fr";
  const tk = staffMessages(locale).tickets;
  const sp = await searchParams;
  const [listings, members] = manage ? await Promise.all([ticketListings(access.organizationId), taskAssignees(access.organizationId)]) : [[], []];
  const raw = {
    statut: Object.hasOwn(TICKET_STATUS_PARAM, one(sp.statut)) ? one(sp.statut) : "ouvertes",
    priorite: Object.hasOwn(TICKET_PRIORITY_PARAM, one(sp.priorite)) ? one(sp.priorite) : "",
    categorie: Object.hasOwn(TICKET_CATEGORY_PARAM, one(sp.categorie)) ? one(sp.categorie) : "",
    bien: listings.some((l) => l.id === one(sp.bien)) ? one(sp.bien) : "",
    agent: one(sp.agent) === "aucun" || members.some((m) => m.id === one(sp.agent)) ? one(sp.agent) : "",
  };
  const { items, truncated } = await listTickets(access, {
    status: pick(TICKET_STATUS_PARAM, raw.statut),
    priority: pick(TICKET_PRIORITY_PARAM, raw.priorite),
    category: pick(TICKET_CATEGORY_PARAM, raw.categorie),
    listingId: raw.bien || undefined,
    assignee: raw.agent === "aucun" ? "none" : raw.agent || undefined,
  });
  const field = "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 outline-none focus:border-ink focus:ring-1 focus:ring-ink";
  const STATUS_OPTIONS: Record<string, string> = { ouvertes: tk.openOption, ...Object.fromEntries(Object.entries(TICKET_STATUS_PARAM).filter(([, s]) => s in TICKET_STATUS_LABEL).map(([k, s]) => [k, tk.status[s as keyof typeof TICKET_STATUS_LABEL]])), toutes: tk.allF };

  return (
    <AdminPage title={staffMessages(locale).nav["/admin/pannes"]} intro={manage ? tk.introManage : tk.introAgent} locale={locale}>
      <div className="mb-4 flex flex-wrap justify-end gap-2">
        <Link href="/admin/pannes/nouvelle" className="inline-flex h-11 items-center gap-2 rounded-sm bg-brand px-5 font-semibold text-white hover:bg-brand-strong">
          <Plus className="size-4" aria-hidden="true" />
          {staffMessages(locale).common.reportBreakdown}
        </Link>
      </div>

      <form method="get" role="search" aria-label={tk.filterLabel} className="grid gap-3 rounded-lg border border-line bg-white p-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_2fr_1fr_auto] lg:items-end">
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{tk.statusLabel}</span>
          <select name="statut" defaultValue={raw.statut} className={field}>
            {Object.entries(STATUS_OPTIONS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{tk.priorityLabel}</span>
          <select name="priorite" defaultValue={raw.priorite} className={field}>
            <option value="">{tk.allF}</option>
            {Object.entries(TICKET_PRIORITY_PARAM).map(([k, p]) => (
              <option key={k} value={k}>
                {tk.priority[p]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{tk.categoryLabel}</span>
          <select name="categorie" defaultValue={raw.categorie} className={field}>
            <option value="">{tk.allF}</option>
            {Object.entries(TICKET_CATEGORY_PARAM).map(([k, c]) => (
              <option key={k} value={k}>
                {tk.category[c]}
              </option>
            ))}
          </select>
        </label>
        {manage && (
          <>
            <label className="block">
              <span className="mb-1 block text-micro font-medium">{tk.property}</span>
              <select name="bien" defaultValue={raw.bien} className={field}>
                <option value="">{tk.allM}</option>
                {listings.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title} — {l.address}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-micro font-medium">{tk.assignedTo}</span>
              <select name="agent" defaultValue={raw.agent} className={field}>
                <option value="">{tk.allM}</option>
                <option value="aucun">{tk.nobody}</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <button type="submit" className="h-11 rounded-sm bg-ink px-5 font-semibold text-white hover:bg-black">
          {tk.filter}
        </button>
      </form>

      <p className="mt-4 text-ink-muted" data-testid="ticket-count">
        {plural(tk.count, items.length, locale)}
        {truncated && tk.truncated}
      </p>

      {items.length === 0 ? (
        <p className="mt-3 rounded-lg border border-line bg-white p-5 text-ink-muted">{tk.none}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
          {items.map((t) => (
            <li key={t.id} className="flex flex-col gap-2 p-3 md:flex-row md:items-start md:justify-between md:px-4" data-testid="ticket-row" data-priority={t.priority} data-status={t.status}>
              <div className="min-w-0">
                <Link href={`/admin/pannes/${t.id}`} className="font-semibold hover:underline">
                  {t.title}
                </Link>
                <p className="truncate text-caption text-ink-muted">
                  {t.listing.title} · {tk.category[t.category]} · {fill(tk.reportedOn, { date: staffDateTime(new Date(t.createdAt), locale) })}
                  {t.reporter && fill(tk.by, { name: t.reporter.name })}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <TicketBadges ticket={t} locale={locale} />
                  {t.photoCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-caption text-ink-muted">
                      <Camera className="size-3.5" aria-hidden="true" />
                      {plural(tk.photos, t.photoCount, locale)}
                    </span>
                  )}
                </div>
              </div>
              <p className="flex shrink-0 items-center gap-1.5 text-caption" data-testid="ticket-assignee">
                <UserRound className="size-3.5" aria-hidden="true" />
                {t.assignee ? t.assignee.name : <span className="text-ink-muted">{tk.nobody}</span>}
              </p>
            </li>
          ))}
        </ul>
      )}
    </AdminPage>
  );
}
