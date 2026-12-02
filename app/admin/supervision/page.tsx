import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { AssignForm } from "@/components/admin/tasks/TaskForms";
import { dayHeading, TaskCard } from "@/components/admin/tasks/TaskSummary";
import { addDays, isoDay, parseDay } from "@/lib/admin/calendar";
import { plural, staffMessages } from "@/lib/i18n/staff";
import { TASK_STATUS_PARAM } from "@/lib/operations/labels";
import { requireAdminPage } from "@/lib/server/authz";
import { supervisedListingIds } from "@/lib/server/operations/supervision";
import { listTasks, taskAssignees, tasksToday, taskListings, type TaskView } from "@/lib/server/operations/tasks";
import { staffTitle } from "@/lib/server/staff-metadata";
import { assignSupervisedTaskAction } from "./actions";

export const generateMetadata = staffTitle("Supervision");

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const pick = <T extends Record<string, string>>(map: T, v: string): T[keyof T] | undefined => (Object.hasOwn(map, v) ? map[v as keyof T] : undefined);
const SPANS = { "1": 1, "3": 3, "7": 7, "14": 14 } as const;

/**
 * Supervision: every task of the homes the caller supervises (an associé: every home) over a period — who does each
 * one, their phone, where it is (started on, finished on) — and its assignment. An agent with no portfolio is told so.
 * No amounts; the tasks' own pages are those of « Mes tâches » (a supervisor may work on the tasks of their homes).
 */
export default function Page({ searchParams }: PageProps<"/admin/supervision">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Search> }) {
  const access = await requireAdminPage("/admin/supervision");
  const { organizationId } = access;
  const locale = access.user.locale ?? "fr";
  const m = staffMessages(locale);
  const o = m.operations;
  const s = m.supervision;
  const scope = await supervisedListingIds(access);

  if (scope && scope.length === 0) {
    return (
      <AdminPage title={m.nav["/admin/supervision"]} intro={s.intro} locale={locale}>
        <p className="rounded-lg border border-line bg-white p-5 text-ink-muted" data-testid="supervision-empty">
          {s.noPortfolio}
        </p>
        <p className="mt-4">
          <Link href="/admin/taches-libres" className="font-semibold underline underline-offset-2">
            {s.seeFree}
          </Link>
        </p>
      </AdminPage>
    );
  }

  const sp = await searchParams;
  const today = tasksToday();
  const [allListings, members] = await Promise.all([taskListings(organizationId), taskAssignees(organizationId)]);
  const listings = scope ? allListings.filter((l) => scope.includes(l.id)) : allListings;
  const raw = {
    du: parseDay(one(sp.du)) ? one(sp.du) : isoDay(today),
    jours: Object.hasOwn(SPANS, one(sp.jours)) ? one(sp.jours) : "7",
    bien: listings.some((l) => l.id === one(sp.bien)) ? one(sp.bien) : "",
    agent: one(sp.agent) === "aucun" || members.some((u) => u.id === one(sp.agent)) ? one(sp.agent) : "",
    statut: Object.hasOwn(TASK_STATUS_PARAM, one(sp.statut)) ? one(sp.statut) : "",
  };
  const from = parseDay(raw.du)!;
  const span = SPANS[raw.jours as keyof typeof SPANS];
  const { items, truncated } = await listTasks(organizationId, {
    from,
    to: addDays(from, span),
    listingId: raw.bien || undefined,
    listingIds: scope ?? undefined,
    assignee: raw.agent === "aucun" ? "none" : raw.agent || undefined,
    status: pick(TASK_STATUS_PARAM, raw.statut),
  });
  const byDay = new Map<string, TaskView[]>();
  for (const t of items) byDay.set(t.scheduledDate, [...(byDay.get(t.scheduledDate) ?? []), t]);
  const unassigned = items.filter((t) => !t.assignee && (t.status === "TODO" || t.status === "IN_PROGRESS")).length;
  const field = "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 outline-none focus:border-ink focus:ring-1 focus:ring-ink";
  const nav = (days: number) => `/admin/supervision?${new URLSearchParams({ ...raw, du: isoDay(addDays(from, days)) })}`;

  return (
    <AdminPage title={m.nav["/admin/supervision"]} intro={s.intro} locale={locale}>
      <p className="mb-3 font-semibold" data-testid="supervision-scope">
        {scope ? plural(s.portfolio, listings.length, locale) : s.allHomes}
      </p>
      <form method="get" role="search" aria-label={o.filterLabel} className="grid gap-3 rounded-lg border border-line bg-white p-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_2fr_1fr_1fr_auto] lg:items-end">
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
            {members.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{o.status}</span>
          <select name="statut" defaultValue={raw.statut} className={field}>
            <option value="">{o.allButCancelled}</option>
            {Object.entries(TASK_STATUS_PARAM).map(([k, st]) => (
              <option key={k} value={k}>
                {m.tasks.status[st]}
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
                  <TaskCard key={t.id} task={t} href={`/admin/mes-taches/${t.id}`} locale={locale}>
                    {(t.status === "TODO" || t.status === "IN_PROGRESS") && (
                      <AssignForm compact taskId={t.id} assigneeId={t.assignee?.id ?? null} members={members} t={o.form} assign={assignSupervisedTaskAction} />
                    )}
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
