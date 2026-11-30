import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { InviteForm } from "@/components/admin/users/InviteForm";
import { INVITATION_DAYS } from "@/lib/admin/users";
import { fill, staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Inviter un utilisateur");

export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { user } = await requireAdminPage("/admin/utilisateurs");
  const locale = user.locale ?? "fr";
  const st = staffMessages(locale);
  return (
    <AdminPage
      title={st.users.invitePage.title}
      locale={locale}
      intro={
        <>
          <Link href="/admin/utilisateurs" className="underline underline-offset-2">
            {st.titles["Utilisateurs"]}
          </Link>
          {fill(st.users.invitePage.intro, { days: INVITATION_DAYS })}
        </>
      }
    >
      <InviteForm t={st.users.forms} roles={st.audit.roles} />
    </AdminPage>
  );
}
