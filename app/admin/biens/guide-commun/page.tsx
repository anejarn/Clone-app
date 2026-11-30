import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ConciergeForm, GuideTexts, RecommendationsManager } from "@/components/admin/guide/GuideForms";
import { requireAdminPage } from "@/lib/server/authz";
import { getGuideSettings } from "@/lib/server/guide/admin";
import { fill, staffMessages } from "@/lib/i18n/staff";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Guide d'accueil : réglages communs");

/** Settings shared by every guide of the organization (ADMIN): the conciergerie's contact, default recommendations. */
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
  const g = t.listings.guide;
  const s = await getGuideSettings(organizationId);
  return (
    <AdminPage
      title={t.titles["Guide d'accueil : réglages communs"]}
      locale={locale}
      intro={
        <>
          <Link href="/admin/biens" className="underline underline-offset-2">
            {t.titles.Biens}
          </Link>{" "}
          · {fill(g.common.intro, { name: s.name })}
        </>
      }
    >
      <div className="space-y-5">
        <GuideTexts texts={g} locale={locale}>
        <ConciergeForm phone={s.conciergePhone} whatsapp={s.conciergeWhatsapp} />
        <RecommendationsManager
          listingId={null}
          items={s.recommendations.map((r) => ({ id: r.id, category: r.category, name: r.name, description: r.description, url: r.url }))}
          title={g.common.recoTitle}
          intro={g.common.recoIntro}
        />
        </GuideTexts>
      </div>
    </AdminPage>
  );
}
