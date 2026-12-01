import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { card, CoownerFallback, CoownerFrame } from "@/components/coowner/CoownerFrame";
import { fill } from "@/lib/i18n/coowner";
import { coownerContext } from "@/lib/server/syndic/context";

export const metadata: Metadata = { title: "Mes copropriétés" };

/** The copropriétaire's copropriétés (V2-5): straight to the only one, else the list. */
export default function Page() {
  return (
    <Suspense fallback={<CoownerFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const c = await coownerContext("/copropriete");
  if (c.memberships.length === 1) redirect(`/copropriete/${c.memberships[0].coproprieteId}`);
  const { t, locale } = c;
  return (
    <CoownerFrame locale={locale} t={t} copro={null} active={null} here="/copropriete" title={t.home.title} intro={fill(t.home.intro, { org: c.organizationName })}>
      {c.memberships.length === 0 ? (
        <p className={card}>{t.home.none}</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2" data-testid="coowner-coproprietes">
          {c.memberships.map((m) => (
            <li key={m.coproprieteId} className={card}>
              <Link href={`/copropriete/${m.coproprieteId}`} className="font-semibold underline">
                {m.coproprieteName}
              </Link>
              {m.council && <p className="mt-1 text-caption text-ink-muted">{t.dashboard.council}</p>}
            </li>
          ))}
        </ul>
      )}
    </CoownerFrame>
  );
}
