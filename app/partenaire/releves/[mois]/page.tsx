import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { card, PartnerFallback, PartnerFrame } from "@/components/partner/PartnerFrame";
import { isMonth } from "@/lib/finance/months";
import { ltr, ownerAmount, ownerDate, ownerMonth } from "@/lib/i18n/bidi";
import { fill } from "@/lib/i18n/partner";
import { partnerContext } from "@/lib/server/partner/context";
import { partnerStatement } from "@/lib/server/partner/portal";

export const metadata: Metadata = { title: "Relevé" };

/** One month's statement of the partner (V2-2): the services carried out, their amounts, paid or not; the PDF. */
export default function Page({ params }: PageProps<"/partenaire/releves/[mois]">) {
  return (
    <Suspense fallback={<PartnerFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ mois: string }> }) {
  const { mois } = await params;
  const { viewer, locale, t } = await partnerContext(isMonth(mois) ? `/partenaire/releves/${mois}` : "/partenaire/releves");
  const s = isMonth(mois) ? await partnerStatement(viewer, mois) : null;
  if (!s) notFound();
  const x = t.statements;
  return (
    <PartnerFrame locale={locale} t={t} active="statements" here={`/partenaire/releves/${s.month}`} title={fill(x.detailTitle, { month: ownerMonth(s.month, locale) })}>
      <p className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link href="/partenaire/releves" className="font-semibold underline underline-offset-2">
          {x.back}
        </Link>
        <a href={`/partenaire/releves/${s.month}/pdf`} className="inline-flex h-11 items-center gap-2 rounded-sm border border-ink bg-white px-4 font-semibold hover:bg-surface-2" data-testid="partner-statement-download">
          <Download className="size-4" aria-hidden="true" />
          {x.download}
        </a>
      </p>
      <dl className={`${card} mb-4 grid grid-cols-3 gap-3`} data-testid="partner-statement-totals">
        <div>
          <dt className="text-caption text-ink-muted">{x.total}</dt>
          <dd className="font-semibold" data-testid="partner-statement-total">
            {ownerAmount(s.totalCents, locale)}
          </dd>
        </div>
        <div>
          <dt className="text-caption text-ink-muted">{x.paid}</dt>
          <dd className="font-semibold">{ownerAmount(s.paidCents, locale)}</dd>
        </div>
        <div>
          <dt className="text-caption text-ink-muted">{x.due}</dt>
          <dd className="font-semibold" data-testid="partner-statement-due">
            {ownerAmount(s.dueCents, locale)}
          </dd>
        </div>
      </dl>
      {s.lines.length === 0 ? (
        <p className={card}>{x.empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full text-start text-body" data-testid="partner-statement-lines">
            <thead>
              <tr className="border-b border-line text-caption text-ink-muted">
                <th scope="col" className="p-3 text-start font-medium">
                  {x.date}
                </th>
                <th scope="col" className="p-3 text-start font-medium">
                  {x.service}
                </th>
                <th scope="col" className="p-3 text-end font-medium">
                  {x.amount}
                </th>
                <th scope="col" className="p-3 text-start font-medium">
                  {x.payment}
                </th>
              </tr>
            </thead>
            <tbody>
              {s.lines.map((l) => (
                <tr key={l.id} className="border-b border-line-soft last:border-0">
                  <td className="whitespace-nowrap p-3">{ownerDate(l.serviceDate, locale)}</td>
                  <td className="p-3">
                    {l.source === "RESIDENT" ? (
                      <Link href={`/partenaire/interventions/${l.id}`} className="underline underline-offset-2" data-testid="partner-statement-job">
                        {l.title}
                      </Link>
                    ) : (
                      l.title
                    )}{" "}
                    <span className="text-caption text-ink-muted">· {fill(t.requests.ref, { ref: ltr(l.reference, locale) })}</span>
                  </td>
                  <td className="whitespace-nowrap p-3 text-end font-semibold">{ownerAmount(l.partnerTotalCents, locale)}</td>
                  <td className="p-3">{l.paid ? x.paidYes : x.paidNo}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PartnerFrame>
  );
}
