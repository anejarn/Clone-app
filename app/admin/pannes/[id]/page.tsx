import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { TicketBadges, ticketStatusLabel } from "@/components/admin/tickets/TicketBadges";
import { CommentForm, CostForm, PriorityForm, StatusForm, TicketAssignForm, TicketPhotoForm } from "@/components/admin/tickets/TicketForms";
import { fill, staffDateTime, staffMessages, staffPrice, type StaffLocale } from "@/lib/i18n/staff";
import { centimesToDirhams } from "@/lib/money";
import { TICKET_PRIORITIES, type TicketPriorityKey, type TicketStatusKey, type TicketWaitingKey } from "@/lib/operations/tickets";
import { requireAdminPage } from "@/lib/server/authz";
import { taskAssignees } from "@/lib/server/operations/tasks";
import { getTicket, type TicketEventView } from "@/lib/server/operations/tickets";
import { ID_RE } from "@/lib/server/schemas";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Panne");

export default function Page({ params, searchParams }: PageProps<"/admin/pannes/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const str = (v: unknown) => (typeof v === "string" ? v : null);

/** One line of the thread, in French. */
function describe(e: TicketEventView, locale: StaffLocale): string {
  const t = staffMessages(locale).tickets;
  const ev = t.ev;
  const priority = (v: string | null) => (v && (TICKET_PRIORITIES as string[]).includes(v) ? t.priority[v as TicketPriorityKey] : undefined);
  const d = e.details;
  switch (e.kind) {
    case "CREATED":
      return fill(ev.created, { priority: priority(str(d.priority) ?? "NORMAL")?.toLowerCase() ?? "?" });
    case "COMMENT":
      return ev.comment;
    case "STATUS":
      return fill(ev.status, { status: ticketStatusLabel((str(d.to) ?? "OPEN") as TicketStatusKey, str(d.waitingFor) as TicketWaitingKey | null, locale) });
    case "ASSIGNED":
      return d.to ? fill(ev.assigned, { name: str(d.toName) ?? ev.aMember }) : ev.unassigned;
    case "PRIORITY":
      return fill(ev.priority, { from: priority(str(d.from)) ?? "?", to: priority(str(d.to)) ?? "?" });
    case "COST": {
      const to = (d.to ?? {}) as { costCents?: number | null; rechargeOwner?: boolean };
      return typeof to.costCents === "number" ? fill(to.rechargeOwner ? ev.costRecharge : ev.cost, { amount: staffPrice(to.costCents, locale) }) : ev.costRemoved;
    }
    case "PHOTO":
      return ev.photo;
  }
}

async function Content({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requireAdminPage("/admin/pannes");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  // Another organization's ticket, or for an agent one that isn't theirs: "not found", as an unknown one.
  const ticket = ID_RE.test(id) ? await getTicket(access, id) : null;
  if (!ticket) notFound();
  const members = ticket.can.manage ? await taskAssignees(access.organizationId) : [];
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale);
  const tk = t.tickets;
  const when = (iso: string) => staffDateTime(new Date(iso), locale);

  return (
    <AdminPage
      title={ticket.title}
      intro={
        <Link href="/admin/pannes" className="underline underline-offset-2">
          {t.nav["/admin/pannes"]}
        </Link>
      }
      locale={locale}
    >
      <div className="space-y-5">
        {sp.cree === "1" && (
          <p role="status" className="flex items-center gap-2 rounded-lg border border-line bg-brand-tint p-4 font-medium text-brand-deep">
            <CheckCircle2 className="size-5 shrink-0" aria-hidden="true" />
            {tk.createdFlash}
          </p>
        )}
        <section className="rounded-lg border border-line bg-white p-4 md:p-6">
          <dl className="grid gap-3 sm:grid-cols-2" data-testid="ticket-facts">
            <div>
              <dt className="text-micro font-medium text-ink-muted">{tk.home}</dt>
              <dd>
                <p className="font-semibold">{ticket.listing.title}</p>
                <p className="text-caption text-ink-muted">{ticket.listing.address}</p>
              </dd>
            </div>
            <div>
              <dt className="text-micro font-medium text-ink-muted">{tk.statusLabel}</dt>
              <dd className="mt-1">
                <TicketBadges ticket={ticket} locale={locale} />
              </dd>
            </div>
            <div>
              <dt className="text-micro font-medium text-ink-muted">{tk.categoryLabel}</dt>
              <dd>{tk.category[ticket.category]}</dd>
            </div>
            <div>
              <dt className="text-micro font-medium text-ink-muted">{tk.reported}</dt>
              <dd>
                {fill(tk.on, { date: when(ticket.createdAt) })}
                {ticket.reporter && fill(tk.by, { name: ticket.reporter.name })}
              </dd>
            </div>
            <div>
              <dt className="text-micro font-medium text-ink-muted">{tk.assignedTo}</dt>
              <dd data-testid="ticket-assignee">{ticket.assignee?.name ?? tk.nobody}</dd>
            </div>
            {ticket.resolvedAt && (
              <div>
                <dt className="text-micro font-medium text-ink-muted">{tk.resolved}</dt>
                <dd>{fill(tk.on, { date: when(ticket.resolvedAt) })}</dd>
              </div>
            )}
            {ticket.task && (
              <div>
                <dt className="text-micro font-medium text-ink-muted">{tk.duringTask}</dt>
                <dd>
                  <Link href={ticket.can.manage ? `/admin/operations/${ticket.task.id}` : `/admin/mes-taches/${ticket.task.id}`} className="underline underline-offset-2">
                    {ticket.task.title}
                  </Link>
                </dd>
              </div>
            )}
            {ticket.bookingId && ticket.can.manage && (
              <div>
                <dt className="text-micro font-medium text-ink-muted">{tk.stay}</dt>
                <dd>
                  <Link href={`/admin/reservations/${ticket.bookingId}`} className="underline underline-offset-2">
                    {tk.seeBooking}
                  </Link>
                </dd>
              </div>
            )}
            {ticket.cost && ticket.cost.cents !== null && (
              <div>
                <dt className="text-micro font-medium text-ink-muted">{tk.cost}</dt>
                <dd data-testid="ticket-cost">
                  {staffPrice(ticket.cost.cents, locale)}
                  {ticket.cost.rechargeOwner && tk.recharge}
                </dd>
              </div>
            )}
            {ticket.description && (
              <div className="sm:col-span-2">
                <dt className="text-micro font-medium text-ink-muted">{tk.details}</dt>
                <dd className="whitespace-pre-line">{ticket.description}</dd>
              </div>
            )}
          </dl>
        </section>

        <section aria-labelledby="photos-title" className="rounded-lg border border-line bg-white p-4 md:p-6">
          <h2 id="photos-title" className="mb-3 text-title-s font-semibold">
            {tk.photosTitle} <span className="font-normal text-ink-muted">({ticket.photos.length})</span>
          </h2>
          {ticket.photos.length > 0 && (
            <ul className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="ticket-photos">
              {ticket.photos.map((p, i) => (
                <li key={p.id}>
                  <a href={p.url} target="_blank" rel="noreferrer">
                    {/* Plain <img>: ticket photos are staff-only (app/media), which the image optimizer can't fetch. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.url} alt={fill(tk.photoAlt, { title: ticket.title, n: i + 1 })} className="aspect-[4/3] w-full rounded-sm border border-line object-cover" loading="lazy" />
                  </a>
                </li>
              ))}
            </ul>
          )}
          {ticket.status !== "CANCELLED" && <TicketPhotoForm ticketId={ticket.id} t={tk.form} />}
        </section>

        <div className="grid gap-5 lg:grid-cols-2">
          {ticket.can.statuses.length > 0 && <StatusForm ticketId={ticket.id} status={ticket.status} waitingFor={ticket.waitingFor} statuses={ticket.can.statuses} t={tk.form} labels={{ thread: tk.thread, status: tk.status, waiting: tk.waiting }} />}
          {ticket.can.manage && <TicketAssignForm ticketId={ticket.id} assigneeId={ticket.assignee?.id ?? null} members={members} t={tk.form} nobody={tk.nobody} />}
          {ticket.can.manage && <PriorityForm ticketId={ticket.id} priority={ticket.priority} t={tk.form} labels={{ title: tk.priorityLabel, priority: tk.priority }} />}
          {ticket.can.manage && ticket.cost && (
            <CostForm ticketId={ticket.id} cost={ticket.cost.cents === null ? "" : centimesToDirhams(ticket.cost.cents)} rechargeOwner={ticket.cost.rechargeOwner} t={tk.form} />
          )}
        </div>

        <section aria-labelledby="thread-title" className="space-y-3">
          <h2 id="thread-title" className="text-title-s font-semibold">
            {tk.thread}
          </h2>
          <ol className="divide-y divide-line rounded-lg border border-line bg-white" data-testid="ticket-thread">
            {ticket.events.map((e) => (
              <li key={e.id} className="p-3 md:px-4" data-kind={e.kind}>
                <p className="text-caption text-ink-muted">
                  <time dateTime={e.createdAt}>{when(e.createdAt)}</time>
                </p>
                <p>
                  <strong>{e.author ?? tk.formerMember}</strong> {describe(e, locale)}
                </p>
                {e.body && <p className="mt-1 whitespace-pre-line rounded-sm bg-surface-2 p-2">{e.body}</p>}
              </li>
            ))}
          </ol>
          <CommentForm ticketId={ticket.id} t={tk.form} />
        </section>
      </div>
    </AdminPage>
  );
}
