import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { PromoFields } from "@/components/admin/site/PromoFields";
import { ActionForm } from "@/components/quality/ActionForm";
import { promoSummary } from "@/components/admin/site/promo-summary";
import { fill, staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { listPromoCodes } from "@/lib/server/promo";
import { staffTitle } from "@/lib/server/staff-metadata";
import { createPromoAction } from "../actions";

export const generateMetadata = staffTitle("Codes promo");

/** V2-3: the organization's promo codes (associés): list with uses, new code. */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { organizationId, user } = await requireAdminPage("/admin/site");
  const locale = user.locale ?? "fr";
  const t = staffMessages(locale).direct.promo;
  const [codes, homes] = await Promise.all([
    listPromoCodes(organizationId),
    db.listing.findMany({ where: { organizationId, category: "HOME" }, select: { id: true, title: true }, orderBy: [{ title: "asc" }, { id: "asc" }] }),
  ]);
  return (
    <AdminPage title={t.title} intro={t.intro} locale={locale}>
      <Link href="/admin/site" className="mb-4 inline-block font-medium underline underline-offset-2">
        {t.back}
      </Link>
      <section aria-labelledby="list" className="rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="list" className="text-title-s font-semibold">
          {fill(t.list, { n: codes.length })}
        </h2>
        {codes.length === 0 ? (
          <p className="mt-2 text-ink-muted">{t.none}</p>
        ) : (
          <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label={t.title}>
            <table className="w-full min-w-[720px] text-body" data-testid="promo-codes">
              <thead>
                <tr className="border-b border-line text-caption text-ink-muted">
                  <th className="py-2 pe-3 text-start font-medium">{t.columns.code}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t.columns.discount}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t.columns.validity}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t.columns.conditions}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t.columns.uses}</th>
                  <th className="py-2 text-start font-medium">{t.columns.status}</th>
                </tr>
              </thead>
              <tbody>
                {codes.map((p) => {
                  const s = promoSummary(p, t, locale);
                  return (
                    <tr key={p.id} className="border-b border-line last:border-0" data-testid="promo-row" data-code={p.code}>
                      <td className="py-2 pe-3">
                        <Link href={`/admin/site/codes-promo/${p.id}`} className="font-mono font-semibold underline underline-offset-2">
                          {p.code}
                        </Link>
                      </td>
                      <td className="py-2 pe-3">{s.discount}</td>
                      <td className="py-2 pe-3">{s.validity}</td>
                      <td className="py-2 pe-3">{s.conditions}</td>
                      <td className="py-2 pe-3">{s.uses}</td>
                      <td className="py-2">{p.active ? t.on : t.offStatus}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section aria-labelledby="new" className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="new" className="text-title-s font-semibold">
          {t.new}
        </h2>
        <ActionForm action={createPromoAction} submit={t.create} className="mt-3 space-y-4" testId="promo-new">
          <PromoFields t={t} homes={homes} />
        </ActionForm>
      </section>
    </AdminPage>
  );
}
