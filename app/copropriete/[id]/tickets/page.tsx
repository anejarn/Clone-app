import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { card, CoownerFallback, CoownerFrame } from "@/components/coowner/CoownerFrame";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { ownerDate } from "@/lib/i18n/bidi";
import { fill } from "@/lib/i18n/coowner";
import { db } from "@/lib/server/db";
import { isoOf } from "@/lib/server/syndic/common";
import { coownerContext, frameOf } from "@/lib/server/syndic/context";
import { coownerTickets, TICKET_AREAS } from "@/lib/server/syndic/tickets";
import { createTicketAction } from "../../actions";

export const metadata: Metadata = { title: "Tickets" };

/** The copropriété's common-area tickets (V2-5) and the form to report one. */
export default function Page(props: PageProps<"/copropriete/[id]/tickets">) {
  return (
    <Suspense fallback={<CoownerFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/copropriete/[id]/tickets">) {
  const { id } = await params;
  const c = await coownerContext(`/copropriete/${id}/tickets`, id);
  const { t, locale } = c;
  const [tickets, buildings] = await Promise.all([coownerTickets(c.viewer, id), db.coproBuilding.findMany({ where: { coproprieteId: id, organizationId: c.viewer.organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true } })]);
  const k = t.tickets;
  return (
    <CoownerFrame {...frameOf(c)} active="tickets" here={`/copropriete/${id}/tickets`} title={k.title} intro={k.intro}>
      <details className={`${card} mb-6`}>
        <summary className="cursor-pointer font-semibold">{k.new}</summary>
        <ActionForm action={createTicketAction.bind(null, id)} submit={k.submit} className="mt-4 space-y-3" testId="coowner-ticket-form">
          <div>
            <label htmlFor="area" className={labelClass}>
              {k.area}
            </label>
            <select id="area" name="area" className={fieldClass} defaultValue="OTHER">
              {TICKET_AREAS.map((a) => (
                <option key={a} value={a}>
                  {t.area[a]}
                </option>
              ))}
            </select>
          </div>
          {buildings.length > 0 && (
            <div>
              <label htmlFor="buildingId" className={labelClass}>
                {k.building}
              </label>
              <select id="buildingId" name="buildingId" className={fieldClass} defaultValue="">
                <option value="">{k.anyBuilding}</option>
                {buildings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label htmlFor="title" className={labelClass}>
              {k.titleField}
            </label>
            <input id="title" name="title" required minLength={3} maxLength={160} className={fieldClass} />
          </div>
          <div>
            <label htmlFor="description" className={labelClass}>
              {k.description}
            </label>
            <textarea id="description" name="description" maxLength={4000} rows={4} className={`${fieldClass} h-auto py-2`} />
          </div>
          <div>
            <label htmlFor="photos" className={labelClass}>
              {k.photos}
            </label>
            <input id="photos" name="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple className="block w-full text-caption" />
          </div>
        </ActionForm>
      </details>
      {tickets.length === 0 ? (
        <p className={card}>{k.none}</p>
      ) : (
        <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="coowner-tickets">
          {tickets.map((x) => (
            <li key={x.id} data-testid="coowner-ticket-row">
              <Link href={`/copropriete/${id}/tickets/${x.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3 hover:bg-surface-2">
                <span>
                  <span className="block font-semibold">
                    <bdi>{x.title}</bdi>
                  </span>
                  <span className="block text-caption text-ink-muted">
                    {t.area[x.area]}
                    {x.building && <> · {x.building.name}</>} · {fill(k.opened, { date: ownerDate(isoOf(x.createdAt), locale) })}
                    {x.mine && <> · {k.mine}</>}
                  </span>
                </span>
                <span className="text-caption font-semibold">{t.ticketStatus[x.status]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </CoownerFrame>
  );
}
