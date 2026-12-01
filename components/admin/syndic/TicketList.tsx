import Link from "next/link";
import { staffDate, type StaffLocale, type StaffMessages } from "@/lib/i18n/staff";
import type { CoproTicketArea, CoproTicketStatus } from "@/lib/generated/prisma/enums";

export interface TicketRow {
  id: string;
  title: string;
  area: CoproTicketArea;
  status: CoproTicketStatus;
  createdAt: Date;
  copropriete: { name: string };
  building: { name: string } | null;
  assignee: { name: string } | null;
}

/** Common-area tickets (V2-5), for the team. */
export function TicketList({ rows, t, locale, showCopro }: { rows: TicketRow[]; t: StaffMessages["syndic"]; locale: StaffLocale; showCopro: boolean }) {
  if (rows.length === 0) return <p className="rounded-lg border border-line bg-white p-4">{t.tickets.none}</p>;
  return (
    <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="syndic-tickets">
      {rows.map((x) => (
        <li key={x.id}>
          <Link href={`/admin/syndic/tickets/${x.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3 hover:bg-surface-2">
            <span>
              <span className="block font-semibold">{x.title}</span>
              <span className="block text-caption text-ink-muted">
                {showCopro && <>{x.copropriete.name} · </>}
                {t.area[x.area]}
                {x.building && <> · {x.building.name}</>} · {staffDate(x.createdAt, locale)}
                {x.assignee && <> · {x.assignee.name}</>}
              </span>
            </span>
            <span className="text-caption font-semibold">{t.ticketStatus[x.status]}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
