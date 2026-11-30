import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { card, PartnerFallback, PartnerFrame } from "@/components/partner/PartnerFrame";
import { ownerAmount, ownerMonth } from "@/lib/i18n/bidi";
import { fill } from "@/lib/i18n/partner";
import { partnerContext } from "@/lib/server/partner/context";
import { partnerMonths } from "@/lib/server/partner/portal";

export const metadata: Metadata = { title: "Relevés" };

/** The partner's monthly statements (V2-2): one per month with services carried out, the current month first. */
export default function Page() {
  return (
    <Suspense fallback={<PartnerFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { viewer, locale, t, organizationName } = await partnerContext("/partenaire/releves");
  const months = await partnerMonths(viewer);
  const x = t.statements;
  return (
    <PartnerFrame locale={locale} t={t} active="statements" here="/partenaire/releves" title={x.title} intro={fill(x.intro, { org: organizationName })}>
      {months.every((m) => m.count === 0) && <p className={`${card} mb-4`}>{x.none}</p>}
      <ul className="space-y-3" data-testid="partner-months">
        {months.map((m) => (
          <li key={m.month} className={card} data-month={m.month}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-title-s font-semibold">
                <Link href={`/partenaire/releves/${m.month}`} className="hover:underline">
                  {ownerMonth(m.month, locale)}
                </Link>
              </h2>
              <Link href={`/partenaire/releves/${m.month}`} className="inline-flex h-11 items-center rounded-sm border border-ink px-4 font-semibold hover:bg-surface-2">
                {x.open}
              </Link>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-body md:grid-cols-4">
              <div>
                <dt className="text-caption text-ink-muted">{x.count}</dt>
                <dd className="font-semibold">{m.count}</dd>
              </div>
              <div>
                <dt className="text-caption text-ink-muted">{x.total}</dt>
                <dd className="font-semibold">{ownerAmount(m.totalCents, locale)}</dd>
              </div>
              <div>
                <dt className="text-caption text-ink-muted">{x.paid}</dt>
                <dd className="font-semibold">{ownerAmount(m.paidCents, locale)}</dd>
              </div>
              <div>
                <dt className="text-caption text-ink-muted">{x.due}</dt>
                <dd className="font-semibold">{ownerAmount(m.dueCents, locale)}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </PartnerFrame>
  );
}
