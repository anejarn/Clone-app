import { Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { AssignForm } from "@/components/admin/tasks/TaskForms";
import { dayHeading, TaskCard } from "@/components/admin/tasks/TaskSummary";
import { addDays, isoDay, parseDay } from "@/lib/admin/calendar";
import { plural, staffMessages } from "@/lib/i18n/staff";
import { TASK_STATUS_PARAM, TASK_TYPE_PARAM } from "@/lib/operations/labels";
import { requireAdminPage } from "@/lib/server/authz";
import { listTasks, taskAssignees, tasksToday, taskListings, type TaskView } from "@/lib/server/operations/tasks";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Opérations");

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const pick = <T extends Record<string, string>>(map: T, v: string): T[keyof T] | undefined => (Object.hasOwn(map, v) ? map[v as keyof T] : undefined);
const SPANS = { "1": 1, "3": 3, "7": 7, "14": 14 } as const;

export default function Page({ searchParams }: PageProps<"/admin/operations">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Search> }) {
  const access = await requireAdminPage("/admin/operations");
  const { organizationId } = access;
  const locale = access.user.locale ?? "fr";
  const m = staffMessages(locale);
  const o = m.operations;
  const sp = await searchParams;
  const today = tasksToday();
  const [listings, members] = await Promise.all([taskListings(organizationId), taskAssignees(organizationId)]);
  const raw = {
    du: parseDay(one(sp.du)) ? one(sp.du) : isoDay(today),
    jours: Object.hasOwn(SPANS, one(sp.jours)) ? one(sp.jours) : "7",
    bien: listings.some((l) => l.id === one(sp.bien)) ? one(sp.bien) : "",
    agent: one(sp.agent) === "aucun" || members.some((m) => m.id === one(sp.agent)) ? one(sp.agent) : "",
    statut: Object.hasOwn(TASK_STATUS_PARAM, one(sp.statut)) ? one(sp.statut) : "",
    type: Object.hasOwn(TASK_TYPE_PARAM, one(sp.type)) ? one(sp.type) : "",
  };
  const from = parseDay(raw.du)!;
  const span = SPANS[raw.jours as keyof typeof SPANS];
  const { items, truncated } = await listTasks(organizationId, {
    from,
    to: addDays(from, span),
    listingId: raw.bien || undefined,
    assignee: raw.agent === "aucun" ? "none" : raw.agent || undefined,
    status: pick(TASK_STATUS_PARAM, raw.statut),
    type: pick(TASK_TYPE_PARAM, raw.type),
  });
  const byDay = new Map<string, TaskView[]>();
  for (const t of items) byDay.set(t.scheduledDate, [...(byDay.get(t.scheduledDate) ?? []), t]);
  const unassigned = items.filter((t) => !t.assignee && (t.status === "TODO" || t.status === "IN_PROGRESS")).length;
  const field = "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 outline-none focus:border-ink focus:ring-1 focus:ring-ink";
  const nav = (days: number) => `/admin/operations?${new URLSearchParams({ ...raw, du: isoDay(addDays(from, days)) })}`;

  return (
    <AdminPage title={m.nav["/admin/operations"]} intro={o.intro} locale={locale}>
      <div className="mb-4 flex flex-wrap justify-end gap-2">
        <Link href="/admin/operations/nouvelle" className="inline-flex h-11 items-center gap-2 rounded-sm bg-brand px-5 font-semibold text-white hover:bg-brand-strong">
          <Plus className="size-4" aria-hidden="true" />
          {o.newTask}
        </Link>
      </div>

      <form method="get" role="search" aria-label={o.filterLabel} className="grid gap-3 rounded-lg border border-line bg-white p-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_2fr_1fr_1fr_1fr_auto] lg:items-end">
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{o.from}</span>
          <input type="date" name="du" defaultValue={raw.du} className={field} />
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{o.period}</span>
          <select name="jours" defaultValue={raw.jours} className={field}>
            {[1, 3, 7, 14].map((n) => (
              <option key={n} value={String(n)}>
                {plural(m.common.days, n, locale)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{o.property}</span>
          <select name="bien" defaultValue={raw.bien} className={field}>
            <option value="">{o.allM}</option>
            {listings.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title} — {l.address}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{o.agent}</span>
          <select name="agent" defaultValue={raw.agent} className={field}>
            <option value="">{o.allM}</option>
            <option value="aucun">{o.unassignedOption}</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{o.status}</span>
          <select name="statut" defaultValue={raw.statut} className={field}>
            <option value="">{o.allButCancelled}</option>
            {Object.entries(TASK_STATUS_PARAM).map(([k, s]) => (
              <option key={k} value={k}>
                {m.tasks.status[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{o.type}</span>
          <select name="type" defaultValue={raw.type} className={field}>
            <option value="">{o.allM}</option>
            {Object.entries(TASK_TYPE_PARAM).map(([k, t]) => (
              <option key={k} value={k}>
                {m.tasks.type[t]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="h-11 rounded-sm bg-ink px-5 font-semibold text-white hover:bg-black">
          {o.filter}
        </button>
      </form>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-ink-muted" data-testid="task-count">
          {plural(m.common.tasks, items.length, locale)}
          {unassigned > 0 && <span className="font-semibold text-error"> · {plural(o.unassignedCount, unassigned, locale)}</span>}
          {truncated && o.truncated}
        </p>
        <nav aria-label={o.period} className="flex gap-3">
          <Link href={nav(-span)} className="font-semibold underline underline-offset-2">
            {o.previous}
          </Link>
          <Link href={nav(span)} className="font-semibold underline underline-offset-2">
            {o.next}
          </Link>
        </nav>
      </div>

      {items.length === 0 ? (
        <p className="mt-3 rounded-lg border border-line bg-white p-5 text-ink-muted">{o.none}</p>
      ) : (
        <div className="mt-3 space-y-5">
          {[...byDay].map(([d, tasks]) => (
            <section key={d} aria-labelledby={`day-${d}`} data-testid="task-day" data-day={d}>
              <h2 id={`day-${d}`} className="mb-2 text-title-s font-semibold">
                {dayHeading(d, isoDay(today), locale)} <span className="font-normal text-ink-muted">· {plural(m.common.tasks, tasks.length, locale)}</span>
              </h2>
              <ul className="divide-y divide-line rounded-lg border border-line bg-white">
                {tasks.map((t) => (
                  <TaskCard key={t.id} task={t} href={`/admin/operations/${t.id}`} locale={locale}>
                    {(t.status === "TODO" || t.status === "IN_PROGRESS") && <AssignForm compact taskId={t.id} assigneeId={t.assignee?.id ?? null} members={members} t={o.form} />}
                  </TaskCard>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </AdminPage>
  );
}
