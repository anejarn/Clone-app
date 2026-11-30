import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ListingForm } from "@/components/admin/listings/ListingForm";
import { newListingFormValues } from "@/lib/admin/listing-form";
import { listingFormOptions } from "@/lib/server/admin/listings";
import { requireAdminPage } from "@/lib/server/authz";
import { createListingAction } from "../actions";
import { staffMessages } from "@/lib/i18n/staff";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Nouveau bien");

export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { user, organizationId } = await requireAdminPage("/admin/biens");
  const locale = user.locale ?? "fr";
  const t = staffMessages(locale);
  const { defaultCommissionBps, ...options } = await listingFormOptions(organizationId);
  return (
    <AdminPage
      title={t.titles["Nouveau bien"]}
      locale={locale}
      intro={
        <>
          <Link href="/admin/biens" className="underline underline-offset-2">
            {t.titles.Biens}
          </Link>{" "}
          · {t.listings.newIntro}
        </>
      }
    >
      <ListingForm t={t.listings} locale={locale} mode="create" action={createListingAction} options={options} initial={newListingFormValues(defaultCommissionBps)} cancelHref="/admin/biens" />
    </AdminPage>
  );
}
