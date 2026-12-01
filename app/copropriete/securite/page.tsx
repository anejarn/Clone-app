import type { Metadata } from "next";
import { Suspense } from "react";
import { TwoFactorSetup } from "@/app/admin/securite/TwoFactorSetup";
import { CoownerFallback, CoownerFrame } from "@/components/coowner/CoownerFrame";
import { staffMessages } from "@/lib/i18n/staff";
import { coownerContext, frameOf } from "@/lib/server/syndic/context";

export const metadata: Metadata = { title: "Sécurité du compte" };

/** Double authentification for copropriétaires (V2-5): optional, as for owners; once on, every sign-in asks for the code. */
export default function Page() {
  return (
    <Suspense fallback={<CoownerFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const c = await coownerContext("/copropriete/securite");
  const { t, access } = c;
  const first = c.memberships[0];
  const frame = frameOf({ ...c, current: first ?? null });
  return (
    <CoownerFrame {...frame} active="security" here="/copropriete/securite" title={t.security.title} intro={t.security.intro}>
      {t.security.note && <p className="mb-4 text-caption text-ink-muted">{t.security.note}</p>}
      <div lang="fr" dir="ltr">
        <TwoFactorSetup enabled={access.user.twoFactorEnabled} t={staffMessages("fr").twoFactor} doneHref="/copropriete" doneLabel="Retour à l'espace copropriétaire" />
      </div>
    </CoownerFrame>
  );
}
