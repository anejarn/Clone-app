import type { Metadata } from "next";
import { Suspense } from "react";
import { TwoFactorSetup } from "@/app/admin/securite/TwoFactorSetup";
import { PartnerFallback, PartnerFrame } from "@/components/partner/PartnerFrame";
import { staffMessages } from "@/lib/i18n/staff";
import { partnerContext } from "@/lib/server/partner/context";

export const metadata: Metadata = { title: "Sécurité du compte" };

/** Double authentification for partners (V2-2): optional, as for owners; once on, every sign-in asks for the code. */
export default function Page() {
  return (
    <Suspense fallback={<PartnerFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { access, locale, t } = await partnerContext("/partenaire/securite");
  return (
    <PartnerFrame locale={locale} t={t} active="security" here="/partenaire/securite" title={t.security.title} intro={t.security.intro}>
      {t.security.note && <p className="mb-4 text-caption text-ink-muted">{t.security.note}</p>}
      <div lang="fr" dir="ltr">
        <TwoFactorSetup enabled={access.user.twoFactorEnabled} t={staffMessages("fr").twoFactor} doneHref="/partenaire" doneLabel="Retour à l'espace partenaire" />
      </div>
    </PartnerFrame>
  );
}
