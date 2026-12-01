import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { staffMessages } from "@/lib/i18n/staff";
import { LOCALE_INFO, isGuestLocale } from "@/lib/i18n/locales";
import { requireAdminPage } from "@/lib/server/authz";
import { neighbourhoods } from "@/lib/server/neighbourhoods";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Pages quartiers");

/** V2-3: the neighbourhood pages of the public site (associés): one per neighbourhood with a published home. */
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
  const t = staffMessages(locale).direct.pages;
  const list = await neighbourhoods(organizationId);
  return (
    <AdminPage title={t.title} intro={t.intro} locale={locale}>
      <Link href="/admin/site" className="mb-4 inline-block font-medium underline underline-offset-2">
        {t.back}
      </Link>
      <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-label={t.title}>
        {list.length === 0 ? (
          <p className="text-ink-muted">{t.none}</p>
        ) : (
          <ul className="divide-y divide-line" data-testid="neighbourhood-pages">
            {list.map((n) => (
              <li key={n.slug} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between" data-slug={n.slug}>
                <div>
                  <p className="font-medium">{n.name}</p>
                  <p className="text-caption text-ink-muted">
                    {t.homes} : {n.homes} · {t.languages} : {n.languages.length ? n.languages.map((l) => (isGuestLocale(l) ? LOCALE_INFO[l].nativeName : l)).join(", ") : t.noLanguage}
                  </p>
                </div>
                <div className="flex gap-4">
                  <a href={`/fr/quartiers/${n.slug}`} className="underline underline-offset-2">
                    {t.view}
                  </a>
                  <Link href={`/admin/site/quartiers/${n.slug}`} className="font-medium underline underline-offset-2">
                    {t.edit}
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </AdminPage>
  );
}
