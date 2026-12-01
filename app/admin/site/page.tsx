import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { fill, staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { siteOrigin } from "@/lib/server/guest-locale";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Site direct");

/** V2-3: the direct booking site's settings (associés): promo codes, neighbourhood pages. */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { user } = await requireAdminPage("/admin/site");
  const locale = user.locale ?? "fr";
  const t = staffMessages(locale).direct.hub;
  const origin = await siteOrigin();
  return (
    <AdminPage title={t.title} intro={t.intro} locale={locale}>
      <div className="grid gap-4 md:grid-cols-2">
        <Link href="/admin/site/codes-promo" className="block rounded-lg border border-line bg-white p-4 hover:border-ink md:p-6">
          <span className="text-title-s font-semibold">{t.promos}</span>
          <span className="mt-1 block text-ink-muted">{t.promosHelp}</span>
        </Link>
        <Link href="/admin/site/quartiers" className="block rounded-lg border border-line bg-white p-4 hover:border-ink md:p-6">
          <span className="text-title-s font-semibold">{t.pages}</span>
          <span className="mt-1 block text-ink-muted">{t.pagesHelp}</span>
        </Link>
      </div>
      <p className="mt-6 text-caption text-ink-muted" dir="auto">
        {fill(t.sitemap, { url: `${origin}/sitemap.xml` })}
      </p>
    </AdminPage>
  );
}
