import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ClaimButton } from "@/components/admin/tasks/ClaimButton";
import { dayHeading, TaskCard } from "@/components/admin/tasks/TaskSummary";
import { isoDay } from "@/lib/admin/calendar";
import { fill, plural, staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { FREE_TASK_DAYS, freeTasks, tasksToday, type TaskView } from "@/lib/server/operations/tasks";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Tâches à prendre");

/**
 * « Tâches à prendre »: the organization's free tasks (nobody assigned, not started) of the coming days, day by day.
 * An agent takes the ones they can do; a taken task moves to « Mes tâches » and « Ma journée ». Only what is needed to
 * choose: the home, its address, the day and the time window — no guest contact, no access code before the task is theirs.
 */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const access = await requireAdminPage("/admin/taches-libres");
  const locale = access.user.locale ?? "fr";
  const m = staffMessages(locale);
  const s = m.supervision;
  const today = tasksToday();
  const tasks = await freeTasks(access.organizationId, today);
  const byDay = new Map<string, TaskView[]>();
  for (const t of tasks) byDay.set(t.scheduledDate, [...(byDay.get(t.scheduledDate) ?? []), t]);

  return (
    <AdminPage title={m.nav["/admin/taches-libres"]} intro={fill(s.freeIntro, { days: FREE_TASK_DAYS })} locale={locale}>
      <p className="mb-4">
        <Link href="/admin/mes-taches" className="font-semibold underline underline-offset-2">
          {m.nav["/admin/mes-taches"]}
        </Link>
      </p>
      {tasks.length === 0 ? (
        <p className="rounded-lg border border-line bg-white p-5 text-ink-muted" data-testid="free-tasks-empty">
          {s.freeNone}
        </p>
      ) : (
        <div className="space-y-5">
          {[...byDay].map(([d, list]) => (
            <section key={d} aria-labelledby={`day-${d}`} data-testid="task-day" data-day={d}>
              <h2 id={`day-${d}`} className="mb-2 text-title-s font-semibold">
                {dayHeading(d, isoDay(today), locale)} <span className="font-normal text-ink-muted">· {plural(m.common.tasks, list.length, locale)}</span>
              </h2>
              <ul className="divide-y divide-line rounded-lg border border-line bg-white">
                {list.map((t) => (
                  <FreeTask key={t.id} task={t} locale={locale} texts={{ take: s.take, taking: s.taking }} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </AdminPage>
  );
}

/** A free task without what only its doer needs: no guest name or phone, no notes (TaskCard shows neither). */
function FreeTask({ task, locale, texts }: { task: TaskView; locale: Parameters<typeof staffMessages>[0]; texts: { take: string; taking: string } }) {
  return (
    <TaskCard task={task} locale={locale} showAssignee={false}>
      <ClaimButton taskId={task.id} t={texts} />
    </TaskCard>
  );
}
