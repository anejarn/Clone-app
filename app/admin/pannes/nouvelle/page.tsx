import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { NewTicketForm } from "@/components/admin/tickets/TicketForms";
import { staffMessages } from "@/lib/i18n/staff";
import { taskTitleText } from "@/lib/operations/labels";
import { requireAdminPage } from "@/lib/server/authz";
import { ticketListings, ticketSourceTask } from "@/lib/server/operations/tickets";
import { ID_RE } from "@/lib/server/schemas";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Signaler une panne");

/** A new breakdown report, on a home, or from a task (?tache=<id>: an agent only from their own tasks). */
export default function Page({ searchParams }: PageProps<"/admin/pannes/nouvelle">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requireAdminPage("/admin/pannes");
  const sp = await searchParams;
  const taskId = typeof sp.tache === "string" ? sp.tache : "";
  const task = taskId ? (ID_RE.test(taskId) ? await ticketSourceTask(access, taskId) : null) : undefined;
  if (task === null) notFound();
  const listings = task ? [] : await ticketListings(access.organizationId);
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale);
  const tk = t.tickets;
  const bien = typeof sp.bien === "string" && listings.some((l) => l.id === sp.bien) ? sp.bien : undefined;

  return (
    <AdminPage
      title={t.common.reportBreakdown}
      intro={
        <>
          {tk.newIntro}{" "}
          <Link href="/admin/pannes" className="underline underline-offset-2">
            {tk.allTickets}
          </Link>
        </>
      }
      locale={locale}
    >
      <div className="max-w-2xl">
        <NewTicketForm
          listings={listings}
          defaultListingId={bien}
          t={tk.form}
          labels={{ property: tk.property, category: tk.categoryLabel, priority: tk.priorityLabel, categories: tk.category, priorities: tk.priority }}
          task={task ? { id: task.id, label: `${taskTitleText(task.title, task.type, staffMessages(locale).tasks)} · ${task.listing?.title ?? ""}` } : undefined}
        />
      </div>
    </AdminPage>
  );
}
