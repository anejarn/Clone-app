import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { card, CoownerFallback, CoownerFrame } from "@/components/coowner/CoownerFrame";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { ownerDate } from "@/lib/i18n/bidi";
import { coownerDateTime, fill } from "@/lib/i18n/coowner";
import { isoOf } from "@/lib/server/syndic/common";
import { coownerContext, frameOf } from "@/lib/server/syndic/context";
import { coownerTicket } from "@/lib/server/syndic/tickets";
import type { CoproTicketStatus } from "@/lib/generated/prisma/enums";
import { commentTicketAction } from "../../../actions";

export const metadata: Metadata = { title: "Ticket" };

/** One ticket of the copropriété (V2-5): description, photos, follow-up, the form to comment. */
export default function Page(props: PageProps<"/copropriete/[id]/tickets/[ticketId]">) {
  return (
    <Suspense fallback={<CoownerFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/copropriete/[id]/tickets/[ticketId]">) {
  const { id, ticketId } = await params;
  const c = await coownerContext(`/copropriete/${id}/tickets/${ticketId}`, id);
  const { t, locale } = c;
  const k = t.tickets;
  const x = await coownerTicket(c.viewer, id, ticketId);
  const here = `/copropriete/${id}/tickets/${ticketId}`;
  if (!x) {
    return (
      <CoownerFrame {...frameOf(c)} active="tickets" here={here} title={k.notFound}>
        <Link href={`/copropriete/${id}/tickets`} className="underline">
          {k.back}
        </Link>
      </CoownerFrame>
    );
  }
  return (
    <CoownerFrame {...frameOf(c)} active="tickets" here={here} title={x.title}>
      <Link href={`/copropriete/${id}/tickets`} className="mb-4 inline-block underline">
        {k.back}
      </Link>
      <section className={`${card} mb-6`}>
        <p className="font-semibold" data-testid="coowner-ticket-status">
          {t.ticketStatus[x.status]}
        </p>
        <p className="text-caption text-ink-muted">
          {t.area[x.area]}
          {x.building && <> · {x.building.name}</>} · {fill(k.opened, { date: ownerDate(isoOf(x.createdAt), locale) })}
          {x.resolvedAt && <> · {fill(k.resolved, { date: ownerDate(isoOf(x.resolvedAt), locale) })}</>}
          {x.mine && <> · {k.mine}</>}
        </p>
        {x.supplier && <p className="mt-1 text-caption">{fill(k.supplier, { name: x.supplier })}</p>}
        {x.description && <p className="mt-3 whitespace-pre-line">{x.description}</p>}
        {x.files.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {x.files.map((f) => (
              <li key={f.id}>
                <a href={`/copropriete/${id}/fichiers/${f.id}`} target="_blank" rel="noopener">
                  {/* eslint-disable-next-line @next/next/no-img-element -- private file served by the portal's route */}
                  <img src={`/copropriete/${id}/fichiers/${f.id}`} alt={f.title} className="size-24 rounded-sm object-cover" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="history" className="mb-6">
        <h2 id="history" className="mb-3 text-title-s font-semibold">
          {k.history}
        </h2>
        <ol className="space-y-2" data-testid="coowner-ticket-history">
          {x.events.map((e) => (
            <li key={e.id} className={card}>
              <p className="text-caption text-ink-muted">
                {k.who[e.who]} · {coownerDateTime(e.createdAt, locale)}
              </p>
              <p className="font-medium">{e.kind === "STATUS" && e.to ? fill(k.event.STATUS, { status: t.ticketStatus[e.to as CoproTicketStatus] ?? e.to }) : k.event[e.kind as "CREATED" | "COMMENT" | "PHOTO"]}</p>
              {e.body && <p className="whitespace-pre-line">{e.body}</p>}
            </li>
          ))}
        </ol>
      </section>
      <ActionForm action={commentTicketAction.bind(null, id, x.id)} submit={k.send} className={`${card} space-y-3`}>
        <label htmlFor="comment" className={labelClass}>
          {k.comment}
        </label>
        <textarea id="comment" name="comment" required maxLength={2000} rows={3} className={`${fieldClass} h-auto py-2`} />
      </ActionForm>
    </CoownerFrame>
  );
}
