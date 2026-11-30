import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ServiceForm } from "@/components/admin/concierge/ConciergeForms";
import { requireAdminPage } from "@/lib/server/authz";
import { partnerChoices } from "@/lib/server/concierge/admin";
import { staffMessages } from "@/lib/i18n/staff";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Nouveau service");

/** A new service of the catalogue (associés): it needs an active partner. */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const access = await requireAdminPage("/admin/conciergerie/gestion");
  const partners = await partnerChoices(access);
  const locale = access.user.locale ?? "fr";
  const st = staffMessages(locale);
  const c = st.concierge;
  return (
    <AdminPage title={st.titles["Nouveau service"]} intro={c.service.newIntro} locale={locale}>
      <p className="mb-4">
        <Link href="/admin/conciergerie" className="font-semibold underline underline-offset-2">
          {c.back}
        </Link>
      </p>
      {partners.length === 0 ? (
        <p className="rounded-lg border border-line bg-white p-5">
          {c.service.partnerFirst}{" "}
          <Link href="/admin/conciergerie/gestion" className="font-semibold underline underline-offset-2">
            {c.catalog.partners}
          </Link>
          .
        </p>
      ) : (
        <div className="max-w-4xl">
          <ServiceForm partners={partners} t={c.forms} labels={c} />
        </div>
      )}
    </AdminPage>
  );
}
