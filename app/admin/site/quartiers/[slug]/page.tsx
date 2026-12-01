import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffMessages } from "@/lib/i18n/staff";
import { GUEST_LOCALES, LOCALE_INFO } from "@/lib/i18n/locales";
import { MAX_BODY, MAX_INTRO } from "@/lib/site/neighbourhood";
import { requireAdminPage } from "@/lib/server/authz";
import { neighbourhoodTexts } from "@/lib/server/neighbourhoods";
import { staffTitle } from "@/lib/server/staff-metadata";
import { saveNeighbourhoodAction } from "../../actions";

export const generateMetadata = staffTitle("Page quartier");

/** V2-3: the texts of a neighbourhood page in the seven guest languages (associés). */
export default function Page({ params }: PageProps<"/admin/site/quartiers/[slug]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ slug: string }> }) {
  const { organizationId, user } = await requireAdminPage("/admin/site");
  const locale = user.locale ?? "fr";
  const t = staffMessages(locale).direct.pages;
  const { slug } = await params;
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) notFound();
  const data = await neighbourhoodTexts(organizationId, slug);
  if (!data) notFound();
  return (
    <AdminPage title={fill(t.editTitle, { place: data.place.name })} intro={t.editIntro} locale={locale}>
      <Link href="/admin/site/quartiers" className="mb-4 inline-block font-medium underline underline-offset-2">
        {t.backList}
      </Link>
      <ActionForm action={saveNeighbourhoodAction.bind(null, slug)} submit={t.save} className="space-y-6" testId="neighbourhood-form">
        {GUEST_LOCALES.map((l) => (
          <fieldset key={l} className="rounded-lg border border-line bg-white p-4" lang={LOCALE_INFO[l].hreflang} dir={LOCALE_INFO[l].dir}>
            <legend className="px-1 font-semibold">{LOCALE_INFO[l].nativeName}</legend>
            <label className="block">
              <span className={labelClass}>{t.introLabel}</span>
              <input name={`intro_${l}`} maxLength={MAX_INTRO} defaultValue={data.texts[l]?.intro ?? ""} className={fieldClass} />
            </label>
            <label className="mt-3 block">
              <span className={labelClass}>{t.bodyLabel}</span>
              <textarea name={`body_${l}`} maxLength={MAX_BODY} rows={5} defaultValue={data.texts[l]?.body ?? ""} className="w-full rounded-sm border border-ink-faint bg-white p-3 text-body outline-none focus:border-ink focus:ring-1 focus:ring-ink" />
            </label>
          </fieldset>
        ))}
      </ActionForm>
    </AdminPage>
  );
}
