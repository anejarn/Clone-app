import type { TicketPriority, TicketStatus, TicketWaitingFor } from "@/lib/generated/prisma/enums";
import { fill, staffMessages, type StaffLocale } from "@/lib/i18n/staff";

const pill = "inline-flex items-center gap-1 rounded-pill border px-2.5 py-0.5 text-caption font-medium";

const PRIORITY_STYLE: Record<TicketPriority, string> = {
  LOW: "border-line bg-white text-ink-muted",
  NORMAL: "border-line bg-white text-ink",
  HIGH: "border-[#b45309] bg-[#fff7ed] text-[#7c2d12]",
  URGENT: "border-error bg-error text-white",
};

const STATUS_STYLE: Record<TicketStatus, string> = {
  OPEN: "border-ink bg-white text-ink",
  IN_PROGRESS: "border-brand bg-brand-tint text-brand-deep",
  WAITING: "border-[#b45309] bg-[#fff7ed] text-[#7c2d12]",
  RESOLVED: "border-success bg-[#e8f5e9] text-[#1b5e20]",
  CANCELLED: "border-line bg-surface-3 text-ink-muted line-through",
};

/** The badges' texts in the member's language (lib/i18n/staff `tickets`). */
export function ticketStatusLabel(status: TicketStatus, waitingFor: TicketWaitingFor | null, locale: StaffLocale = "fr"): string {
  const t = staffMessages(locale).tickets;
  return status === "WAITING" && waitingFor ? fill(t.waitingStatus, { what: t.waiting[waitingFor] }) : t.status[status];
}

export function TicketPriorityBadge({ priority, locale = "fr" }: { priority: TicketPriority; locale?: StaffLocale }) {
  const t = staffMessages(locale).tickets;
  return (
    <span className={`${pill} ${PRIORITY_STYLE[priority]}`} data-testid="ticket-priority" data-priority={priority}>
      {priority === "URGENT" ? t.urgent : fill(t.priorityBadge, { priority: t.priority[priority].toLowerCase() })}
    </span>
  );
}

export function TicketStatusBadge({ status, waitingFor, locale = "fr" }: { status: TicketStatus; waitingFor: TicketWaitingFor | null; locale?: StaffLocale }) {
  return (
    <span className={`${pill} ${STATUS_STYLE[status]}`} data-testid="ticket-status" data-status={status}>
      {ticketStatusLabel(status, waitingFor, locale)}
    </span>
  );
}

export function TicketBadges({ ticket, locale = "fr" }: { ticket: { priority: TicketPriority; status: TicketStatus; waitingFor: TicketWaitingFor | null }; locale?: StaffLocale }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <TicketPriorityBadge priority={ticket.priority} locale={locale} />
      <TicketStatusBadge status={ticket.status} waitingFor={ticket.waitingFor} locale={locale} />
    </span>
  );
}
