import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { PromoFields } from "@/components/admin/site/PromoFields";
import { promoSummary } from "@/components/admin/site/promo-summary";
import { ActionForm } from "@/components/quality/ActionForm";
import { staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { getPromoCode } from "@/lib/server/promo";
import { ID_RE } from "@/lib/server/schemas";
import { staffTitle } from "@/lib/server/staff-metadata";
import { deletePromoAction, updatePromoAction } from "../../actions";

export const generateMetadata = staffTitle("Code promo");

/** V2-3: one promo code (associés): edit, turn off, delete when never used. */
export default function Page({ params }: PageProps<"/admin/site/codes-promo/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { organizationId, user } = await requireAdminPage("/admin/site");
  const locale = user.locale ?? "fr";
  const t = staffMessages(locale).direct.promo;
  const { id } = await params;
  if (!ID_RE.test(id)) notFound();
  const [promo, homes] = await Promise.all([
    getPromoCode(organizationId, id),
    db.listing.findMany({ where: { organizationId, category: "HOME" }, select: { id: true, title: true }, orderBy: [{ title: "asc" }, { id: "asc" }] }),
  ]);
  if (!promo) notFound();
  const s = promoSummary(promo, t, locale);
  return (
    <AdminPage title={promo.code} intro={`${s.discount} · ${s.validity} · ${s.conditions} · ${t.columns.uses} ${s.uses}`} locale={locale}>
      <Link href="/admin/site/codes-promo" className="mb-4 inline-block font-medium underline underline-offset-2">
        {t.backList}
      </Link>
      <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-label={promo.code}>
        <ActionForm action={updatePromoAction.bind(null, promo.id)} submit={t.save} className="space-y-4" testId="promo-edit">
          <PromoFields t={t} homes={homes} promo={promo} />
        </ActionForm>
        <ActionForm action={deletePromoAction.bind(null, promo.id)} submit={t.delete} variant="link" className="mt-6 space-y-2" confirmText={t.confirmDelete} />
      </section>
    </AdminPage>
  );
}
