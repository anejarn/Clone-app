import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ManualTaskForm } from "@/components/admin/tasks/TaskForms";
import { isoDay } from "@/lib/admin/calendar";
import { staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { taskAssignees, tasksToday, taskListings } from "@/lib/server/operations/tasks";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Nouvelle tâche");

export default function Page({ searchParams }: PageProps<"/admin/operations/nouvelle">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requireAdminPage("/admin/operations");
  const { organizationId } = access;
  const locale = access.user.locale ?? "fr";
  const m = staffMessages(locale);
  const sp = await searchParams;
  const [listings, members] = await Promise.all([taskListings(organizationId), taskAssignees(organizationId)]);
  const bien = typeof sp.bien === "string" && listings.some((l) => l.id === sp.bien) ? sp.bien : undefined;
  return (
    <AdminPage
      title={m.operations.newTask}
      intro={
        <>
          <Link href="/admin/operations" className="underline underline-offset-2">
            {m.nav["/admin/operations"]}
          </Link>{" "}
          · {m.operations.newIntro}
        </>
      }
      locale={locale}
    >
      <ManualTaskForm listings={listings} members={members} defaults={{ day: isoDay(tasksToday()), listingId: bien }} t={m.operations.form} types={m.operations.typeTitle} />
    </AdminPage>
  );
}
