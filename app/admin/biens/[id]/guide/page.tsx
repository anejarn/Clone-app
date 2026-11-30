import { Clock, MapPin, Settings } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { CodesManager, GuideTexts, GuidePhotos, GuideTextsForm, RecommendationsManager, WifiForm } from "@/components/admin/guide/GuideForms";
import { ListingTabs } from "@/components/admin/guide/ListingTabs";
import { AuditList } from "@/components/admin/users/AuditList";
import { recentAudit } from "@/lib/server/audit";
import { defaultMapsUrl } from "@/lib/guide/form";
import { formatTimeOfDay } from "@/lib/operations/schedule";
import { requireAdminPage } from "@/lib/server/authz";
import { getGuideEditor } from "@/lib/server/guide/admin";
import { ID_RE } from "@/lib/server/schemas";
import { fill, staffMessages } from "@/lib/i18n/staff";
import { isolate } from "@/lib/i18n/staff/text";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Guide d'accueil du bien");

/** Biens → a home → Guide d'accueil (ADMIN): what its guests see in their guide (/guide/<token>). */
export default function Page({ params }: PageProps<"/admin/biens/[id]/guide">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { user, organizationId } = await requireAdminPage("/admin/biens");
  const locale = user.locale ?? "fr";
  const t = staffMessages(locale);
  const g = t.listings.guide;
  const { id } = await params;
  // Another organization's listing is "not found", as an unknown one.
  const ed = ID_RE.test(id) ? await getGuideEditor(organizationId, id) : null;
  if (!ed) notFound();
  const history = await recentAudit(organizationId, { targetId: ed.id });
  return (
    <AdminPage
      title={ed.title}
      locale={locale}
      intro={
        <>
          <Link href="/admin/biens" className="underline underline-offset-2">
            {t.titles.Biens}
          </Link>{" "}
          · {g.page.title} · {ed.placeName}
        </>
      }
    >
      <div className="space-y-5">
        <ListingTabs listingId={ed.id} current="guide" t={t.listings.tabs} />
        <div className="grid gap-3 rounded-lg border border-line bg-white p-4 text-ink md:grid-cols-3 md:p-5">
          <p className="flex items-start gap-2">
            <MapPin className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
            <span>
              {ed.address}, {ed.city}
            </span>
          </p>
          <p className="flex items-start gap-2">
            <Clock className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
            <span>
              {fill(g.page.times, { checkIn: isolate(formatTimeOfDay(ed.times.checkInMinutes), locale), checkOut: isolate(formatTimeOfDay(ed.times.checkOutMinutes), locale) })}
              <span className="block text-caption text-ink-muted">{ed.timesFromListing ? g.page.ownTimes : g.page.orgTimes}</span>
            </span>
          </p>
          <p className="flex items-start gap-2">
            <Settings className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
            <span>
              {fill(g.page.concierge, { contact: ed.concierge.phone ?? ed.concierge.whatsapp ?? g.page.notSet })} ·{" "}
              <Link href="/admin/biens/guide-commun" className="font-semibold underline underline-offset-2">
                {g.page.common}
              </Link>
            </span>
          </p>
        </div>
        <p className="text-ink-muted">{g.page.linkHelp}</p>
        <GuideTexts texts={g} locale={locale}>
        <GuideTextsForm
          listingId={ed.id}
          mapsUrl={ed.guide.mapsUrl}
          defaultMapsUrl={defaultMapsUrl(ed.lat, ed.lng)}
          directions={ed.guide.directions}
          accessInstructions={ed.guide.accessInstructions}
          houseRules={ed.houseRules}
          houseRulesTranslations={ed.guide.houseRulesTranslations}
          useOrgRecommendations={ed.guide.useOrgRecommendations}
          orgRecommendations={ed.orgRecommendations}
        />
        <div className="grid gap-5 lg:grid-cols-2">
          <WifiForm listingId={ed.id} wifiName={ed.guide.wifiName} hasPassword={ed.guide.hasWifiPassword} />
          <GuidePhotos listingId={ed.id} photos={ed.photos} />
        </div>
        <CodesManager listingId={ed.id} codes={ed.codes.map((c) => ({ id: c.id, kind: c.kind, label: c.label }))} hasWifiPassword={ed.guide.hasWifiPassword} />
        <RecommendationsManager
          listingId={ed.id}
          items={ed.recommendations.map((r) => ({ id: r.id, category: r.category, name: r.name, description: r.description, url: r.url }))}
          title={g.page.recoTitle}
          intro={g.page.recoIntro}
        />
        </GuideTexts>
        <section aria-labelledby="guide-history">
          <h2 id="guide-history" className="mb-3 text-title-s font-semibold">
            {g.page.history}
          </h2>
          {/* The audit trail is written in French (components/admin/users/AuditList.tsx). */}
          <div lang="fr" dir="ltr">
            <AuditList entries={history} />
          </div>
        </section>
      </div>
    </AdminPage>
  );
}
