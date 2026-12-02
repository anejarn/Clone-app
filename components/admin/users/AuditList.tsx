import { parseDay } from "@/lib/admin/calendar";
import { formatDate } from "@/lib/format";
import { fill, staffDateTime, staffMad, staffMessages, type StaffLocale, type StaffMessages } from "@/lib/i18n/staff";
import { isolate } from "@/lib/i18n/staff/text";
import type { recentAudit } from "@/lib/server/audit";

type Entry = Awaited<ReturnType<typeof recentAudit>>[number];
type A = StaffMessages["audit"]["action"];

const labelOf = (map: Record<string, string>, v: unknown) => (typeof v === "string" && v in map ? map[v] : "?");
const countOf = (v: unknown) => (typeof v === "number" ? String(v) : "?");

/** One line per entry of audit_logs, in the member's language (lib/i18n/staff `audit`); names and titles stay as typed. */
function describe(e: Entry, t: StaffMessages, locale: StaffLocale): string {
  const x = t.audit;
  const d = (e.details ?? {}) as Record<string, unknown>;
  const say = (k: keyof A, vars: Record<string, string | number> = {}) => fill(x.action[k], vars);
  const target = e.target?.name ?? (typeof d.email === "string" ? d.email : x.anAccount);
  const dayOf = (v: unknown) => {
    const day = typeof v === "string" ? parseDay(v) : null;
    return day ? isolate(formatDate(day), locale) : "?";
  };
  const stayOf = (v: unknown) => {
    const r = (v ?? {}) as { checkIn?: unknown; checkOut?: unknown };
    return fill(x.stay, { from: dayOf(r.checkIn), to: dayOf(r.checkOut) });
  };
  const madOf = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) ? staffMad(v, locale) : "?");
  const roleOf = (v: unknown) => labelOf(x.roles, v).toLowerCase();
  const via = d.via === "task" ? x.fromCheckin : "";
  const minor = d.minor ? x.minor : "";
  const short = d.shortStayAccepted ? x.shortStay : "";
  const c = t.concierge;
  switch (e.action) {
    case "invitation.created":
      return say(e.action, { email: String(d.email), role: roleOf(d.role) });
    case "invitation.resent":
    case "invitation.revoked":
      return say(e.action, { email: String(d.email) });
    case "invitation.accepted":
      return say(e.action, { role: roleOf(d.role) });
    case "user.role_changed":
      return say(e.action, { target, from: roleOf(d.from), to: roleOf(d.to) });
    case "user.two_factor_reset":
    case "user.deactivated":
    case "user.reactivated":
      return say(e.action, { target });
    case "booking.created":
      return say(e.action, { source: d.source === "DIRECT" ? x.direct : labelOf(t.bookings.source, d.source), stay: stayOf(d), short });
    case "owner_block.created":
    case "booking.cancelled":
    case "owner_block.cancelled":
      return say(e.action, { stay: stayOf(d) });
    case "booking.dates_changed":
      return say(e.action, { from: stayOf(d.from), to: stayOf(d.to), short });
    case "user.supervision_changed":
      return say(e.action, { target, homes: typeof d.homes === "number" ? d.homes : "?" });
    case "task.assigned":
      return say(d.to ? "task.assigned" : "task.unassigned");
    case "task.status_changed":
      return say(e.action, { status: labelOf(t.tasks.status, d.to), offline: d.offline ? x.offline : "" });
    case "guide.link_issued":
      return say(d.regenerated ? "guide.link_regenerated" : "guide.link_issued");
    case "guide.secrets_revealed":
      return say(d.via === "task" ? "guide.secrets_revealed_task" : "guide.secrets_revealed");
    case "guide.code_updated":
      return say(d.valueChanged ? "guide.code_updated" : "guide.code_described");
    case "traveler.added":
      return say(e.action, { minor, via });
    case "traveler.updated":
      return say(e.action, { via });
    case "travelers.viewed":
      return say(e.action, { count: countOf(d.count), via });
    case "travelers.declared":
      return say(e.action, { count: countOf(d.count) });
    case "checkin.traveler_added":
      return say(e.action, { minor });
    case "checkin.submitted":
      return say(e.action, { count: countOf(d.travelers) });
    case "checkin.validated":
      return say(e.action, { count: countOf(d.travelers), via });
    case "partner.created":
    case "partner.deleted":
      return say(e.action, { name: String(d.name) });
    case "service.created":
    case "service.deleted":
      return say(e.action, { title: String(d.title) });
    case "service.photo_updated":
      return say(d.removed ? "service.photo_removed" : "service.photo_updated");
    case "service_request.sent":
      return say(e.action, { via: labelOf(c.partnerChannel, d.via) });
    case "service_request.status_changed":
      return say(e.action, { from: labelOf(c.requestStatus, d.from), to: labelOf(c.requestStatus, d.to) });
    case "service_request.price_set": {
      const to = d.to as Record<string, unknown> | undefined;
      return say(e.action, { sale: madOf(to?.saleTotalCents), partner: madOf(to?.partnerTotalCents) });
    }
    case "service_request.payment_recorded":
      return say(e.action, { amount: madOf(d.amountCents), method: labelOf(c.payment, d.method).toLowerCase() });
    // V2-2, portail partenaires.
    case "service_request.guest_phone_shared":
      return say(d.shared ? "service_request.guest_phone_shared" : "service_request.guest_phone_hidden");
    case "service_request.partner_paid":
      return say(e.action, { amount: madOf(d.amountCents) });
    case "service_request.partner_accepted":
    case "service_request.partner_refused":
    case "service_request.partner_done":
      return say(e.action, { ref: typeof d.reference === "string" ? isolate(d.reference, locale) : "" });
    default:
      return e.action in x.action ? say(e.action as keyof A) : e.action;
  }
}

/** The audit trail of a record (booking, expense, partner, user…), in the member's language (French by default). */
export function AuditList({ entries, locale = "fr" }: { entries: Entry[]; locale?: StaffLocale }) {
  const t = staffMessages(locale);
  if (entries.length === 0) return <p className="rounded-lg border border-line bg-white p-5 text-ink-muted">{t.audit.none}</p>;
  return (
    <ul className="divide-y divide-line rounded-lg border border-line bg-white" data-testid="audit-rows">
      {entries.map((e) => (
        <li key={e.id} className="flex flex-col gap-0.5 p-3 md:flex-row md:gap-4 md:px-4">
          <time dateTime={e.createdAt.toISOString()} className="shrink-0 text-caption text-ink-muted md:w-40">
            {staffDateTime(e.createdAt, locale)}
          </time>
          <p className="min-w-0 break-words">
            <strong>{e.actor?.name ?? (e.action.startsWith("checkin.") ? t.audit.guestCheckin : t.audit.system)}</strong> {describe(e, t, locale)}
          </p>
        </li>
      ))}
    </ul>
  );
}
