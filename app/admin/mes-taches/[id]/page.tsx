import { IdCard, Wrench } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { TaskCodes } from "@/components/admin/guide/GuideForms";
import { staffMessages } from "@/lib/i18n/staff";
import { TaskFacts } from "@/components/admin/tasks/TaskSummary";
import { TaskWork } from "@/components/admin/tasks/TaskWork";
import { canSeeAllTasks } from "@/lib/admin/sections";
import { requireAdminPage } from "@/lib/server/authz";
import { canRevealForTask } from "@/lib/guide/access";
import { canCaptureForTask } from "@/lib/declarations/access";
import { getTask, tasksToday } from "@/lib/server/operations/tasks";
import { ID_RE } from "@/lib/server/schemas";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Tâche");

/** A task to do: what, where, when, and its check-list with photos. Agents reach only their own tasks (404 otherwise). */
export default function Page({ params }: PageProps<"/admin/mes-taches/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAdminPage("/admin/mes-taches");
  const { id } = await params;
  const task = ID_RE.test(id) ? await getTask(access, id) : null;
  if (!task) notFound();
  const admin = canSeeAllTasks(access.user.role);
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale);

  return (
    <AdminPage
      title={`${task.title} · ${task.listingTitle}`}
      locale={locale}
      intro={
        <>
          <Link href="/admin/mes-taches" className="underline underline-offset-2">
            {t.nav["/admin/mes-taches"]}
          </Link>
          {admin && (
            <>
              {" · "}
              <Link href={`/admin/operations/${task.id}`} className="underline underline-offset-2">
                {t.myTasks.operationsSheet}
              </Link>
            </>
          )}
        </>
      }
    >
      <div className="space-y-5">
        <section className="rounded-lg border border-line bg-white p-4 md:p-6">
          <TaskFacts task={task} locale={locale} />
          {task.listingId && (
          <Link href={`/admin/pannes/nouvelle?tache=${task.id}`} className="mt-4 inline-flex h-11 items-center gap-2 rounded-sm border border-ink bg-white px-4 font-semibold hover:bg-surface-2">
            <Wrench className="size-4" aria-hidden="true" />
            {t.common.reportBreakdown}
          </Link>
          )}
        </section>
        {task.listingId && canRevealForTask({ role: access.user.role, userId: access.user.id }, { assigneeId: task.assignee?.id ?? null, scheduledDate: new Date(`${task.scheduledDate}T00:00:00Z`), status: task.status }, tasksToday()) && (
          <TaskCodes taskId={task.id} t={t.myTasks.codes} kinds={t.listings.guide.codeKind} />
        )}
        {canCaptureForTask(
          { role: access.user.role, userId: access.user.id },
          { type: task.type, bookingId: task.booking?.id ?? null, assigneeId: task.assignee?.id ?? null, scheduledDate: new Date(`${task.scheduledDate}T00:00:00Z`), status: task.status },
          tasksToday(),
        ) && (
          <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="travelers-link-title" data-testid="task-travelers">
            <h2 id="travelers-link-title" className="text-title-s font-semibold">
              {t.myTasks.travelersTitle}
            </h2>
            <p className="mt-1 text-ink-muted">{t.myTasks.travelersIntro}</p>
            <Link href={`/admin/mes-taches/${task.id}/voyageurs`} className="mt-3 inline-flex h-11 items-center gap-2 rounded-sm bg-brand px-4 font-semibold text-white hover:bg-brand-strong">
              <IdCard className="size-4" aria-hidden="true" />
              {t.myTasks.travelersAction}
            </Link>
          </section>
        )}
        {task.status === "CANCELLED" ? (
          <p className="rounded-lg border border-line bg-white p-4 text-ink-muted">{t.myTasks.cancelled}</p>
        ) : (
          <TaskWork taskId={task.id} status={task.status} items={task.items} t={t.work} locale={locale} />
        )}
      </div>
    </AdminPage>
  );
}
