"use client";

import { useActionState } from "react";
import {
  assignTaskAction,
  cancelTaskAction,
  createTaskAction,
  reopenTaskAction,
  rescheduleTaskAction,
  updateTaskNotesAction,
  type TaskActionState,
} from "@/app/admin/operations/actions";
import { Button } from "@/components/ui/Button";
import { TASK_LIMITS } from "@/lib/admin/task-form";
import type { StaffMessages } from "@/lib/i18n/staff";
import { TASK_TYPES } from "@/lib/operations/labels";

/** The forms' texts, in the member's language, from the server page (lib/i18n/staff `operations.form`). */
type FormTexts = StaffMessages["operations"]["form"];

/** Forms of Opérations (associés). Each posts to a server action that checks access and the rules again. */

export interface Member {
  id: string;
  name: string;
  role: string;
}

const input =
  "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink aria-[invalid=true]:border-error";
const card = "rounded-lg border border-line bg-white p-4 md:p-6";

function Feedback({ state }: { state: TaskActionState }) {
  if (state.error) {
    return (
      <div role="alert" className="rounded-sm border border-error bg-[#fdecea] p-3 text-error">
        <p>{state.error}</p>
        {state.fieldErrors && (
          <ul className="mt-1 list-disc ps-5">
            {Object.entries(state.fieldErrors).map(([k, m]) => (
              <li key={k}>{m}</li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  if (state.message) {
    return (
      <p role="status" className="rounded-sm bg-brand-tint p-3 font-medium text-brand-deep">
        {state.message}
      </p>
    );
  }
  return null;
}

function MemberOptions({ members, t }: { members: Member[]; t: FormTexts }) {
  const role: Record<string, string> = { ADMIN: t.roleADMIN, AGENT: t.roleAGENT };
  return (
    <>
      {members.map((m) => (
        <option key={m.id} value={m.id}>
          {m.name} ({role[m.role] ?? m.role})
        </option>
      ))}
    </>
  );
}

/** `assign`: another server action with the same shape (Supervision: a supervisor's assignment, checked on their homes). */
export function AssignForm({
  taskId,
  assigneeId,
  members,
  t,
  compact = false,
  assign = assignTaskAction,
}: {
  taskId: string;
  assigneeId: string | null;
  members: Member[];
  t: FormTexts;
  compact?: boolean;
  assign?: (taskId: string, prev: TaskActionState, form: FormData) => Promise<TaskActionState>;
}) {
  const [state, action, pending] = useActionState(assign.bind(null, taskId), {});
  if (compact) {
    return (
      <form action={action} className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor={`assignee-${taskId}`}>
          {t.assignTo}
        </label>
        <select id={`assignee-${taskId}`} name="assigneeId" defaultValue={assigneeId ?? ""} className="h-9 rounded-sm border border-ink-faint bg-white px-2 text-body">
          <option value="">{t.nobody}</option>
          <MemberOptions members={members} t={t} />
        </select>
        <Button type="submit" variant="outline" size="sm" disabled={pending} className="h-9">
          {pending ? "…" : t.assign}
        </Button>
        {state.error && (
          <span role="alert" className="w-full text-caption text-error">
            {state.error}
          </span>
        )}
      </form>
    );
  }
  return (
    <form action={action} className={`${card} space-y-3`}>
      <h2 className="text-title-s font-semibold">{t.assignment}</h2>
      <Feedback state={state} />
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{t.assignTo}</span>
        <select name="assigneeId" defaultValue={assigneeId ?? ""} className={input}>
          <option value="">{t.nobodyUnassigned}</option>
          <MemberOptions members={members} t={t} />
        </select>
      </label>
      <Button type="submit" variant="dark" disabled={pending}>
        {pending ? t.wait : t.saveAssignment}
      </Button>
    </form>
  );
}

function TimeFields({ day, start, end, errors, t }: { day: string; start: string; end: string; errors?: TaskActionState["fieldErrors"]; t: FormTexts }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{t.date}</span>
        <input type="date" name="day" required defaultValue={day} aria-invalid={!!errors?.day} className={input} />
      </label>
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{t.start}</span>
        <input type="time" name="start" required defaultValue={start} aria-invalid={!!errors?.start} className={input} />
      </label>
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{t.end}</span>
        <input type="time" name="end" required defaultValue={end} aria-invalid={!!errors?.end} className={input} />
      </label>
    </div>
  );
}

export function RescheduleTaskForm({ taskId, day, start, end, t }: { taskId: string; day: string; start: string; end: string; t: FormTexts }) {
  const [state, action, pending] = useActionState(rescheduleTaskAction.bind(null, taskId), {});
  return (
    <form action={action} noValidate className={`${card} space-y-3`}>
      <h2 className="text-title-s font-semibold">{t.schedule}</h2>
      <p className="text-ink-muted">{t.scheduleText}</p>
      <Feedback state={state} />
      <TimeFields day={day} start={start} end={end} errors={state.fieldErrors} t={t} />
      <Button type="submit" variant="dark" disabled={pending}>
        {pending ? t.wait : t.saveSchedule}
      </Button>
    </form>
  );
}

export function NotesForm({ taskId, notes, t }: { taskId: string; notes: string | null; t: FormTexts }) {
  const [state, action, pending] = useActionState(updateTaskNotesAction.bind(null, taskId), {});
  return (
    <form action={action} className={`${card} space-y-3`}>
      <h2 className="text-title-s font-semibold">{t.notesTitle}</h2>
      <Feedback state={state} />
      <label className="block">
        <span className="sr-only">{t.notes}</span>
        <textarea name="notes" rows={3} maxLength={TASK_LIMITS.notes} defaultValue={notes ?? ""} className={`${input} h-auto py-2`} />
      </label>
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? t.wait : t.saveNotes}
      </Button>
    </form>
  );
}

export function CancelTaskForm({ taskId, t }: { taskId: string; t: FormTexts }) {
  const [state, action, pending] = useActionState(cancelTaskAction.bind(null, taskId), {});
  return (
    <form action={action} className={`${card} space-y-3`}>
      <h2 className="text-title-s font-semibold">{t.cancelTitle}</h2>
      <Feedback state={state} />
      <label className="flex items-start gap-3">
        <input type="checkbox" name="confirm" required className="mt-1 size-4 accent-brand" />
        <span>{t.confirmCancel}</span>
      </label>
      <Button type="submit" variant="outline" disabled={pending} className="border-error text-error hover:bg-[#fdecea]">
        {pending ? t.wait : t.cancelTitle}
      </Button>
    </form>
  );
}

export function ReopenTaskForm({ taskId, t }: { taskId: string; t: FormTexts }) {
  const [state, action, pending] = useActionState(reopenTaskAction.bind(null, taskId), {});
  return (
    <form action={action} className={`${card} space-y-3`}>
      <h2 className="text-title-s font-semibold">{t.reopenTitle}</h2>
      <p className="text-ink-muted">{t.reopenText}</p>
      <Feedback state={state} />
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? t.wait : t.reopen}
      </Button>
    </form>
  );
}

export function ManualTaskForm({
  listings,
  members,
  defaults,
  t,
  types,
}: {
  listings: { id: string; title: string; address: string }[];
  members: Member[];
  defaults: { day: string; listingId?: string };
  t: FormTexts;
  types: StaffMessages["operations"]["typeTitle"];
}) {
  const [state, action, pending] = useActionState(createTaskAction, {});
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} noValidate className={`${card} space-y-4`}>
      <Feedback state={state} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{t.property}</span>
          <select name="listingId" required defaultValue={v.listingId ?? defaults.listingId ?? ""} aria-invalid={!!e.listingId} className={input}>
            <option value="">{t.choose}</option>
            {listings.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title} — {l.address}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{t.type}</span>
          <select name="type" required defaultValue={v.type ?? "OTHER"} aria-invalid={!!e.type} className={input}>
            {TASK_TYPES.map((k) => (
              <option key={k} value={k}>
                {types[k]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{t.title}</span>
        <input name="title" maxLength={TASK_LIMITS.title} defaultValue={v.title ?? ""} aria-invalid={!!e.title} className={input} />
      </label>
      <TimeFields day={v.day ?? defaults.day} start={v.start ?? "10:00"} end={v.end ?? "12:00"} errors={e} t={t} />
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{t.assignTo}</span>
        <select name="assigneeId" defaultValue={v.assigneeId ?? ""} aria-invalid={!!e.assigneeId} className={input}>
          <option value="">{t.nobodyYet}</option>
          <MemberOptions members={members} t={t} />
        </select>
      </label>
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{t.notes}</span>
        <textarea name="notes" rows={3} maxLength={TASK_LIMITS.notes} defaultValue={v.notes ?? ""} aria-invalid={!!e.notes} className={`${input} h-auto py-2`} />
      </label>
      <Button type="submit" variant="primary" disabled={pending}>
        {pending ? t.wait : t.create}
      </Button>
    </form>
  );
}
