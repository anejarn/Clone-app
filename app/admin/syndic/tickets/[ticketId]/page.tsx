import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { box } from "@/components/admin/syndic/SyndicTabs";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffDateTime, staffMessages } from "@/lib/i18n/staff";
import type { CoproTicketStatus } from "@/lib/generated/prisma/enums";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { staffTicket, TICKET_STATUSES } from "@/lib/server/syndic/tickets";
import { staffTitle } from "@/lib/server/staff-metadata";
import { updateTicketAction } from "../../actions";

export const generateMetadata = staffTitle("Ticket de partie commune");

/** A common-area ticket (V2-5): description, photos, history; status, agent, supplier, comment. */
export default function Page(props: PageProps<"/admin/syndic/tickets/[ticketId]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/syndic/tickets/[ticketId]">) {
  const { ticketId } = await params;
  const access = await requireAdminPage("/admin/syndic/tickets");
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale).syndic;
  const k = t.tickets;
  const x = await staffTicket(access, ticketId);
  if (!x) notFound();
  const isAdmin = access.user.role === "ADMIN";
  const team = isAdmin ? await db.user.findMany({ where: { organizationId: access.organizationId, role: { in: ["ADMIN", "AGENT"] }, deactivatedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [];
  return (
    <AdminPage title={x.title} intro={`${x.copropriete.name} · ${t.area[x.area]}${x.building ? ` · ${x.building.name}` : ""}`} locale={locale}>
      <Link href={isAdmin ? `/admin/syndic/${x.coproprieteId}/tickets` : "/admin/syndic/tickets"} className="mb-3 inline-block underline">
        {k.back}
      </Link>
      <section className={`${box} mb-6`}>
        <p className="font-semibold" data-testid="syndic-ticket-status">
          {t.ticketStatus[x.status]}
        </p>
        {x.reporter && <p className="text-caption text-ink-muted">{fill(k.reporter, { name: x.reporter.role === "COOWNER" ? `${x.reporter.name} (${k.coowner})` : x.reporter.name })} · {staffDateTime(x.createdAt, locale)}</p>}
        {x.description && <p className="mt-2 whitespace-pre-line">{x.description}</p>}
        {x.files.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {x.files.map((f) => (
              <li key={f.id}>
                <a href={`/admin/syndic/fichiers/${f.id}`} target="_blank" rel="noopener">
                  {/* eslint-disable-next-line @next/next/no-img-element -- private file served by the section's route */}
                  <img src={`/admin/syndic/fichiers/${f.id}`} alt={f.title} className="size-24 rounded-sm object-cover" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
      <ActionForm action={updateTicketAction.bind(null, x.id)} submit={k.save} className={`${box} mb-6 grid gap-3 sm:grid-cols-2`} testId="syndic-ticket-update">
        <div>
          <label htmlFor="status" className={labelClass}>
            {k.status}
          </label>
          <select id="status" name="status" defaultValue={x.status} className={fieldClass}>
            {TICKET_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t.ticketStatus[s]}
              </option>
            ))}
          </select>
        </div>
        {isAdmin && (
          <div>
            <label htmlFor="assigneeId" className={labelClass}>
              {k.assignee}
            </label>
            <select id="assigneeId" name="assigneeId" defaultValue={x.assigneeId ?? ""} className={fieldClass}>
              <option value="">{k.nobody}</option>
              {team.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        )}
        {isAdmin && (
          <div className="sm:col-span-2">
            <label htmlFor="supplier" className={labelClass}>
              {k.supplier}
            </label>
            <input id="supplier" name="supplier" defaultValue={x.supplier} maxLength={160} className={fieldClass} />
          </div>
        )}
        <div className="sm:col-span-2">
          <label htmlFor="comment" className={labelClass}>
            {k.comment}
          </label>
          <textarea id="comment" name="comment" rows={3} maxLength={2000} className={`${fieldClass} h-auto py-2`} />
        </div>
      </ActionForm>
      <h2 className="mb-2 text-title-s font-semibold">{k.history}</h2>
      <ol className="space-y-2">
        {x.events.map((e) => {
          const d = (e.details ?? {}) as { from?: CoproTicketStatus; to?: CoproTicketStatus };
          return (
            <li key={e.id} className={box}>
              <p className="text-caption text-ink-muted">
                {e.author?.name ?? "—"} · {staffDateTime(e.createdAt, locale)}
              </p>
              <p className="font-medium">{e.kind === "STATUS" ? fill(k.event.STATUS, { from: d.from ? t.ticketStatus[d.from] : "", to: d.to ? t.ticketStatus[d.to] : "" }) : k.event[e.kind]}</p>
              {e.body && <p className="whitespace-pre-line">{e.body}</p>}
            </li>
          );
        })}
      </ol>
    </AdminPage>
  );
}
