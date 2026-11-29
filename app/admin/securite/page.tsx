import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { TwoFactorSetup } from "./TwoFactorSetup";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Sécurité du compte");

export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

/** Double authentification: the only back-office page open to staff who haven't turned it on yet. */
async function Content() {
  const { user } = await requireAdminPage("/admin/securite");
  const locale = user.locale ?? "fr";
  const t = staffMessages(locale);
  return (
    <AdminPage title={t.nav["/admin/securite"]} intro={t.twoFactor.intro} locale={locale}>
      <TwoFactorSetup enabled={user.twoFactorEnabled} t={t.twoFactor} />
    </AdminPage>
  );
}
