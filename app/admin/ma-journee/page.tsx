import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { MyDay } from "@/components/admin/journee/MyDay";
import { staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { myDaySnapshot } from "@/lib/server/operations/my-day";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Ma journée");

/**
 * « Ma journée »: today's and tomorrow's tasks of the person signed in, on a phone, with or without network. This
 * page checks access, draws the frame and renders the day as the server has it now (first paint without waiting for
 * JavaScript and a second request); the device then keeps it and refreshes it from GET /api/admin/journee
 * (components/admin/journee/MyDay.tsx, lib/offline/). Installable from the browser menu (app/equipe.webmanifest).
 */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const access = await requireAdminPage("/admin/ma-journee");
  const { user } = access;
  // The day itself in the first paint (the phone still keeps and refreshes it, components/admin/journee/MyDay.tsx).
  const initial = await myDaySnapshot(access);
  const locale = user.locale ?? "fr";
  const t = staffMessages(locale);
  return (
    <AdminPage
      title={t.nav["/admin/ma-journee"]}
      locale={locale}
      intro={
        <>
          {t.myDay.intro}{" "}
          <Link href="/admin/mes-taches" className="underline underline-offset-2">
            {t.myDay.otherDays}
          </Link>
        </>
      }
    >
      {/* Only this page's texts go to the browser, not the catalogs. */}
      <MyDay user={{ id: user.id, name: user.name }} initial={initial} locale={locale} texts={{ myDay: t.myDay, work: t.work, tasks: t.tasks, common: t.common }} />
    </AdminPage>
  );
}
