"use client";

import { Camera } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import {
  addTicketPhotoAction,
  assignTicketAction,
  commentTicketAction,
  createTicketAction,
  setTicketCostAction,
  setTicketPriorityAction,
  setTicketStatusAction,
  type TicketActionState,
} from "@/app/admin/pannes/actions";
import { compressPhoto } from "@/components/admin/tasks/compress";
import { Button } from "@/components/ui/Button";
import { TICKET_LIMITS } from "@/lib/admin/ticket-form";
import type { TicketPriority, TicketStatus, TicketWaitingFor } from "@/lib/generated/prisma/enums";
import type { StaffMessages } from "@/lib/i18n/staff";
import { fill } from "@/lib/i18n/staff/text";
import { TICKET_CATEGORIES, TICKET_PRIORITIES, TICKET_WAITING } from "@/lib/operations/tickets";
import { MAX_PHOTO_BYTES } from "@/lib/storage/images";

/** Forms of Pannes. Each posts to a server action (app/admin/pannes/actions.ts) that checks access and the rules again. */

const input =
  "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink aria-[invalid=true]:border-error";
const card = "rounded-lg border border-line bg-white p-4 md:p-6";
const ACCEPT = ["image/jpeg", "image/png", "image/webp"];

/** The forms' texts, in the member's language, from the server page (lib/i18n/staff `tickets`). */
type Tickets = StaffMessages["tickets"];
type FormTexts = Tickets["form"];

function Feedback({ state }: { state: TicketActionState }) {
  if (state.error) {
    return (
      <div role="alert" className="rounded-sm border border-error bg-[#fdecea] p-3 text-error" data-testid="ticket-error">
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

/** The chosen photo, shrunk like the task photos (compress.ts); an error message when it can't be sent. */
async function preparedPhoto(file: File | undefined | null, t: FormTexts): Promise<{ file?: File; error?: string }> {
  if (!file || file.size === 0) return {};
  if (!ACCEPT.includes(file.type)) return { error: t.badFormat };
  const small = await compressPhoto(file);
  if (small.size > MAX_PHOTO_BYTES) return { error: fill(t.photoTooLarge, { mb: MAX_PHOTO_BYTES / 1024 / 1024 }) };
  return { file: small };
}

function PhotoPicker({ name = "photo", label, chosenText, onChange }: { name?: string; label: string; chosenText: string; onChange?: (f: File | null) => void }) {
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <div>
      <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-sm border border-ink bg-white px-4 font-semibold hover:bg-surface-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink">
        <Camera className="size-4" aria-hidden="true" />
        {label}
        <input
          type="file"
          name={name}
          accept={ACCEPT.join(",")}
          capture="environment"
          className="sr-only"
          aria-label={label}
          onChange={(e) => {
            const f = e.currentTarget.files?.[0] ?? null;
            setChosen(f?.name ?? null);
            onChange?.(f);
          }}
        />
      </label>
      {chosen && <p className="mt-1 text-caption text-ink-muted">{fill(chosenText, { name: chosen })}</p>}
    </div>
  );
}

export interface ListingOption {
  id: string;
  title: string;
  address: string;
}

/** A new ticket, from a task (its home is known) or on a home chosen from the list. One optional photo. */
export function NewTicketForm({
  listings,
  task,
  defaultListingId,
  t,
  labels,
}: {
  listings: ListingOption[];
  task?: { id: string; label: string };
  defaultListingId?: string;
  t: FormTexts;
  labels: { property: string; category: string; priority: string; categories: Tickets["category"]; priorities: Tickets["priority"] };
}) {
  const [state, setState] = useState<TicketActionState>({});
  const [pending, start] = useTransition();
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};

  function submit(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = new FormData(ev.currentTarget);
    start(async () => {
      const photo = await preparedPhoto(form.get("photo") as File | null, t);
      if (photo.error) return setState({ error: photo.error, values: Object.fromEntries([...form].filter(([, x]) => typeof x === "string")) as Record<string, string> });
      form.delete("photo");
      if (photo.file) form.set("photo", photo.file);
      // Redirects to the new ticket's page on success.
      setState(await createTicketAction({}, form));
    });
  }

  return (
    <form onSubmit={submit} noValidate className={`${card} space-y-4`}>
      <Feedback state={state} />
      {task ? (
        <p className="rounded-sm bg-surface-2 p-3">
          <input type="hidden" name="taskId" value={task.id} />
          {t.duringTask} <strong>{task.label}</strong>
        </p>
      ) : (
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{labels.property}</span>
          <select name="listingId" required defaultValue={v.listingId ?? defaultListingId ?? ""} aria-invalid={!!e.listingId} className={input}>
            <option value="">{t.choose}</option>
            {listings.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title} — {l.address}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{t.what}</span>
        <input name="title" required maxLength={TICKET_LIMITS.title} defaultValue={v.title ?? ""} aria-invalid={!!e.title} placeholder={t.whatPlaceholder} className={input} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{labels.category}</span>
          <select name="category" required defaultValue={v.category ?? ""} aria-invalid={!!e.category} className={input}>
            <option value="">{t.choose}</option>
            {TICKET_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {labels.categories[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{labels.priority}</span>
          <select name="priority" defaultValue={v.priority ?? "NORMAL"} aria-invalid={!!e.priority} className={input}>
            {TICKET_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {labels.priorities[p]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{t.details}</span>
        <textarea name="description" rows={4} maxLength={TICKET_LIMITS.description} defaultValue={v.description ?? ""} aria-invalid={!!e.description} className={`${input} h-auto py-2`} />
      </label>
      <PhotoPicker label={t.takePhoto} chosenText={t.photoChosen} />
      <Button type="submit" variant="primary" disabled={pending}>
        {pending ? t.sending : t.submit}
      </Button>
    </form>
  );
}

export function CommentForm({ ticketId, t }: { ticketId: string; t: FormTexts }) {
  const [state, action, pending] = useActionState(commentTicketAction.bind(null, ticketId), {});
  // React resets the form (the text) once the action has run.
  return (
    <form action={action} className={`${card} space-y-3`}>
      <Feedback state={state} />
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{t.addComment}</span>
        <textarea name="body" rows={3} required maxLength={TICKET_LIMITS.comment} className={`${input} h-auto py-2`} />
      </label>
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? t.wait : t.publish}
      </Button>
    </form>
  );
}

export function TicketPhotoForm({ ticketId, t }: { ticketId: string; t: FormTexts }) {
  const [state, setState] = useState<TicketActionState>({});
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      <Feedback state={state} />
      {pending ? (
        <p className="text-ink-muted">{t.sendingPhoto}</p>
      ) : (
        <PhotoPicker
          name="extra"
          label={t.addPhoto}
          chosenText={t.photoChosen}
          onChange={(file) =>
            start(async () => {
              const photo = await preparedPhoto(file, t);
              if (photo.error || !photo.file) return setState({ error: photo.error ?? t.choosePhoto });
              const form = new FormData();
              form.set("photo", photo.file);
              setState(await addTicketPhotoAction(ticketId, form));
            })
          }
        />
      )}
    </div>
  );
}

export function StatusForm({
  ticketId,
  status,
  waitingFor,
  statuses,
  t,
  labels,
}: {
  ticketId: string;
  status: TicketStatus;
  waitingFor: TicketWaitingFor | null;
  statuses: TicketStatus[];
  t: FormTexts;
  labels: { thread: string; status: Tickets["status"]; waiting: Tickets["waiting"] };
}) {
  const [state, action, pending] = useActionState(setTicketStatusAction.bind(null, ticketId), {});
  const [to, setTo] = useState<TicketStatus>(statuses.includes(status) ? status : statuses[0]);
  return (
    <form action={action} className={`${card} space-y-3`}>
      <h2 className="text-title-s font-semibold">{labels.thread}</h2>
      <Feedback state={state} />
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{t.newStatus}</span>
        <select name="status" value={to} onChange={(e) => setTo(e.target.value as TicketStatus)} className={input}>
          {statuses.map((s) => (
            <option key={s} value={s}>
              {labels.status[s]}
            </option>
          ))}
        </select>
      </label>
      {to === "WAITING" && (
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{t.waitingLabel}</span>
          <select name="waitingFor" defaultValue={waitingFor ?? ""} required className={input}>
            <option value="">{t.choose}</option>
            {TICKET_WAITING.map((w) => (
              <option key={w} value={w}>
                {labels.waiting[w]}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{t.noteOptional}</span>
        <input name="note" maxLength={TICKET_LIMITS.comment} className={input} />
      </label>
      <Button type="submit" variant="dark" disabled={pending}>
        {pending ? t.wait : t.saveStatus}
      </Button>
    </form>
  );
}

export function TicketAssignForm({
  ticketId,
  assigneeId,
  members,
  t,
  nobody,
}: {
  ticketId: string;
  assigneeId: string | null;
  members: { id: string; name: string; role: string }[];
  t: FormTexts;
  nobody: string;
}) {
  const [state, action, pending] = useActionState(assignTicketAction.bind(null, ticketId), {});
  return (
    <form action={action} className={`${card} space-y-3`}>
      <h2 className="text-title-s font-semibold">{t.assignment}</h2>
      <Feedback state={state} />
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{t.assignTo}</span>
        <select name="assigneeId" defaultValue={assigneeId ?? ""} className={input}>
          <option value="">{nobody}</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} ({m.role === "ADMIN" ? t.roleADMIN : t.roleAGENT})
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" variant="dark" disabled={pending}>
        {pending ? t.wait : t.saveAssignment}
      </Button>
    </form>
  );
}

export function PriorityForm({ ticketId, priority, t, labels }: { ticketId: string; priority: TicketPriority; t: FormTexts; labels: { title: string; priority: Tickets["priority"] } }) {
  const [state, action, pending] = useActionState(setTicketPriorityAction.bind(null, ticketId), {});
  return (
    <form action={action} className={`${card} space-y-3`}>
      <h2 className="text-title-s font-semibold">{labels.title}</h2>
      <Feedback state={state} />
      <label className="block">
        <span className="sr-only">{labels.title}</span>
        <select name="priority" defaultValue={priority} className={input}>
          {TICKET_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {labels.priority[p]}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? t.wait : t.savePriority}
      </Button>
    </form>
  );
}

export function CostForm({ ticketId, cost, rechargeOwner, t }: { ticketId: string; cost: string; rechargeOwner: boolean; t: FormTexts }) {
  const [state, action, pending] = useActionState(setTicketCostAction.bind(null, ticketId), {});
  return (
    <form action={action} noValidate className={`${card} space-y-3`}>
      <h2 className="text-title-s font-semibold">{t.repairCost}</h2>
      <Feedback state={state} />
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{t.amount}</span>
        <input name="cost" inputMode="decimal" defaultValue={cost} aria-invalid={!!state.fieldErrors?.cost} className={input} />
      </label>
      <label className="flex items-start gap-3">
        <input type="checkbox" name="rechargeOwner" defaultChecked={rechargeOwner} className="mt-1 size-4 accent-brand" />
        <span>{t.rechargeLabel}</span>
      </label>
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? t.wait : t.saveCost}
      </Button>
    </form>
  );
}
