import { Clock, MapPin, UserRound } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { SOURCE_LABEL } from "@/lib/admin/booking-sources";
import { parseDay } from "@/lib/admin/calendar";
import { fill, plural, staffDate, staffDateTime, staffMessages, type StaffLocale } from "@/lib/i18n/staff";
import { dayHeadingText } from "@/lib/i18n/staff/text";
import { distanceText, isOnSite } from "@/lib/operations/geo";
import type { PositionView, TaskView } from "@/lib/server/operations/tasks";
import { TaskStatusBadge, TaskTypeBadge, TurnoverBadge } from "./TaskBadges";

/** A booking source in the member's language: platform names as they are. */
function sourceName(source: keyof typeof SOURCE_LABEL, locale: StaffLocale): string {
  const own = staffMessages(locale).indicators.sources;
  return source === "DIRECT" || source === "OTHER" || source === "OWNER" ? own[source] : SOURCE_LABEL[source];
}

const day = (s: string, locale: StaffLocale) => staffDate(parseDay(s)!, locale);

/** "Lundi 19/10/2026" style heading of a day of tasks. */
export function dayHeading(iso: string, today: string, locale: StaffLocale = "fr"): string {
  return dayHeadingText(iso, today, staffMessages(locale).tasks, locale);
}

const tel = (phone: string) => `tel:${phone.replace(/\s/g, "")}`;

/** A GPS reading next to its time: on site, how far from the home, or not sent; a map link for who supervises. */
function Presence({ position, locale }: { position: PositionView | null; locale: StaffLocale }) {
  const s = staffMessages(locale).supervision;
  if (!position) return <span data-testid="task-presence" data-presence="none"> ({s.noPosition})</span>;
  const d = position.distanceM;
  const state = d === null ? "located" : isOnSite(d, position.accuracyM) ? "on-site" : "away";
  return (
    <span data-testid="task-presence" data-presence={state} className={state === "away" ? "font-semibold text-error" : undefined}>
      {" ("}
      {d === null ? s.located : fill(state === "on-site" ? s.onSite : s.away, { distance: distanceText(d) })}
      {" · "}
      <a href={`https://www.openstreetmap.org/?mlat=${position.lat}&mlon=${position.lng}#map=18/${position.lat}/${position.lng}`} target="_blank" rel="noreferrer" className="underline underline-offset-2">
        {s.map}
      </a>
      {")"}
    </span>
  );
}

/** Where a task is: not started, started on (date and time, GPS reading), finished on (date and time, GPS reading). */
export function TaskProgress({ task, locale = "fr" }: { task: Pick<TaskView, "startedAt" | "completedAt" | "startPosition" | "donePosition">; locale?: StaffLocale }) {
  const s = staffMessages(locale).supervision;
  if (!task.startedAt && !task.completedAt) return <span data-testid="task-timeline">{s.notStarted}</span>;
  return (
    <span data-testid="task-timeline">
      {task.startedAt && fill(s.startedOn, { date: staffDateTime(new Date(task.startedAt), locale) })}
      {task.startedAt && <Presence position={task.startPosition} locale={locale} />}
      {task.startedAt && task.completedAt && " · "}
      {task.completedAt && fill(s.finishedOn, { date: staffDateTime(new Date(task.completedAt), locale) })}
      {task.completedAt && <Presence position={task.donePosition} locale={locale} />}
    </span>
  );
}

/** One task in a list: a link to `href`, the essentials, and optional controls (e.g. assignment). */
/** `href` absent: the title is plain text (a free task the member can't open yet). */
export function TaskCard({ task, href, children, showAssignee = true, locale = "fr" }: { task: TaskView; href?: string; children?: ReactNode; showAssignee?: boolean; locale?: StaffLocale }) {
  const t = staffMessages(locale).tasks;
  return (
    <li className="p-3 md:px-4" data-testid="task-row" data-type={task.type} data-status={task.status} data-listing={task.listingId}>
      <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between md:gap-4">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-caption font-semibold text-ink-muted">
            <Clock className="size-3.5" aria-hidden="true" />
            {task.startTime}–{task.endTime}
          </p>
          {href ? (
            <Link href={href} className="mt-0.5 block font-semibold hover:underline">
              {task.title} · {task.listingTitle}
            </Link>
          ) : (
            <p className="mt-0.5 font-semibold">
              {task.title} · {task.listingTitle}
            </p>
          )}
          <p className="truncate text-caption text-ink-muted">
            {task.address} · {task.placeName}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <TaskTypeBadge type={task.type} t={t} />
            <TaskStatusBadge status={task.status} t={t} />
            {task.turnover && <TurnoverBadge t={t} />}
            {task.booking?.expectedArrival && (
              <span className="text-caption font-semibold text-brand-deep" data-testid="task-expected-arrival">
                {fill(t.expectedArrival, { time: task.booking.expectedArrival })}
              </span>
            )}
            {task.itemCount > 0 && (
              <span className="text-caption text-ink-muted" data-testid="task-progress">
                {fill(plural(t.checked, task.checkedCount, locale), { total: task.itemCount })}
              </span>
            )}
          </div>
        </div>
        <div className="shrink-0 space-y-2 md:text-right">
          {showAssignee && (
            <p className="flex items-center gap-1.5 text-caption md:justify-end" data-testid="task-assignee">
              <UserRound className="size-3.5" aria-hidden="true" />
              {task.assignee ? task.assignee.name : <span className="font-semibold text-error">{t.unassigned}</span>}
              {task.assignee?.phone && (
                <a href={tel(task.assignee.phone)} className="underline underline-offset-2" data-testid="task-assignee-phone">
                  <bdi>{task.assignee.phone}</bdi>
                </a>
              )}
            </p>
          )}
          {showAssignee && task.status !== "CANCELLED" && (
            <p className="text-caption text-ink-muted">
              <TaskProgress task={task} locale={locale} />
            </p>
          )}
          {children}
        </div>
      </div>
    </li>
  );
}

/** What a task is about: the home, the window, the stay it comes from (no amounts). */
export function TaskFacts({ task, bookingHref, locale = "fr" }: { task: TaskView; bookingHref?: string; locale?: StaffLocale }) {
  const m = staffMessages(locale);
  const t = m.tasks;
  return (
    <dl className="grid gap-3 sm:grid-cols-2" data-testid="task-facts">
      <div>
        <dt className="text-micro font-medium text-ink-muted">{t.when}</dt>
        <dd className="font-semibold" data-testid="task-when">
          {day(task.scheduledDate, locale)}, {task.startTime}–{task.endTime}
        </dd>
      </div>
      <div>
        <dt className="text-micro font-medium text-ink-muted">{t.home}</dt>
        <dd>
          <p className="font-semibold">{task.listingTitle}</p>
          <p className="flex items-start gap-1 text-caption text-ink-muted">
            <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {task.address} · {task.placeName}
          </p>
        </dd>
      </div>
      <div>
        <dt className="text-micro font-medium text-ink-muted">{t.statusLabel}</dt>
        <dd className="mt-1 flex flex-wrap gap-1.5">
          <TaskTypeBadge type={task.type} t={t} />
          <TaskStatusBadge status={task.status} t={t} />
          {task.turnover && <TurnoverBadge t={t} />}
        </dd>
      </div>
      <div>
        <dt className="text-micro font-medium text-ink-muted">{t.assignedTo}</dt>
        <dd data-testid="task-assignee">
          {task.assignee?.name ?? t.nobody}
          {task.assignee && (
            <>
              {" · "}
              {task.assignee.phone ? (
                <a href={tel(task.assignee.phone)} className="underline underline-offset-2" data-testid="task-assignee-phone">
                  <bdi>{task.assignee.phone}</bdi>
                </a>
              ) : (
                <span className="text-ink-muted">{m.supervision.noPhone}</span>
              )}
            </>
          )}
        </dd>
      </div>
      <div>
        <dt className="text-micro font-medium text-ink-muted">{m.supervision.progress}</dt>
        <dd>
          <TaskProgress task={task} locale={locale} />
        </dd>
      </div>
      {task.resident && (
        <div className="sm:col-span-2" data-testid="task-resident">
          <dt className="text-micro font-medium text-ink-muted">{t.resident}</dt>
          <dd>
            {task.resident.name}
            {task.resident.phone && (
              <>
                {" · "}
                <a href={`tel:${task.resident.phone.replace(/\s/g, "")}`} className="underline underline-offset-2">
                  <bdi>{task.resident.phone}</bdi>
                </a>
              </>
            )}
          </dd>
        </div>
      )}
      {task.booking && (
        <div className="sm:col-span-2">
          <dt className="text-micro font-medium text-ink-muted">{t.stay}</dt>
          <dd>
            {task.booking.guestName ?? m.common.guest} · {sourceName(task.booking.source, locale)} · {fill(t.stayDates, { from: day(task.booking.checkIn, locale), to: day(task.booking.checkOut, locale) })}
            {task.booking.guests > 0 && ` · ${plural(m.common.guests, task.booking.guests, locale)}`}
            {task.booking.guestPhone && (
              <>
                {" · "}
                <a href={`tel:${task.booking.guestPhone.replace(/\s/g, "")}`} className="underline underline-offset-2">
                  {task.booking.guestPhone}
                </a>
              </>
            )}
            {task.booking.expectedArrival && (
              <>
                {" · "}
                <strong data-testid="task-expected-arrival">{fill(t.expectedArrivalStay, { time: task.booking.expectedArrival })}</strong> {t.onlineCheckin}
              </>
            )}
            {task.booking.cancelled && <span className="ms-2 font-semibold text-error">{m.common.stayCancelled}</span>}
            {bookingHref && (
              <>
                {" · "}
                <Link href={bookingHref} className="underline underline-offset-2">
                  {t.seeBooking}
                </Link>
              </>
            )}
          </dd>
        </div>
      )}
      {task.notes && (
        <div className="sm:col-span-2">
          <dt className="text-micro font-medium text-ink-muted">{m.common.instructions}</dt>
          <dd className="whitespace-pre-line">{task.notes}</dd>
        </div>
      )}
      {task.fieldNotes && (
        <div className="sm:col-span-2">
          <dt className="text-micro font-medium text-ink-muted">{t.agentNotes}</dt>
          <dd className="whitespace-pre-line" data-testid="task-field-notes">
            {task.fieldNotes}
          </dd>
        </div>
      )}
    </dl>
  );
}
