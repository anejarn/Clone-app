import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { card, PartnerFallback, PartnerFrame } from "@/components/partner/PartnerFrame";
import { ltr, ownerAmount, ownerDate } from "@/lib/i18n/bidi";
import { fill, type PartnerLocale, type PartnerMessages } from "@/lib/i18n/partner";
import { formatTimeOfDay } from "@/lib/operations/schedule";
import { partnerContext } from "@/lib/server/partner/context";
import { partnerRequests, type PartnerRequestView } from "@/lib/server/partner/portal";
import { partnerJobs, type PartnerJobView } from "@/lib/server/resident/partner";

export const metadata: Metadata = { title: "Demandes" };

/** The partner's requests (V2-2): to answer, to carry out, history; and what is still due to them. */
export default function Page() {
  return (
    <Suspense fallback={<PartnerFallback />}>
      <Content />
    </Suspense>
  );
}

function RequestList({ items, empty, locale, t, testId }: { items: PartnerRequestView[]; empty: string; locale: PartnerLocale; t: PartnerMessages; testId: string }) {
  if (items.length === 0) return <p className={card}>{empty}</p>;
  return (
    <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid={testId}>
      {items.map((r) => (
        <li key={r.id} data-testid="partner-request-row" data-ref={r.reference}>
          <Link href={`/partenaire/demandes/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3 hover:bg-surface-2 md:p-4">
            <span>
              <span className="block font-semibold">{r.title}</span>
              <span className="block text-caption text-ink-muted">
                {fill(t.requests.when, { date: ownerDate(r.serviceDate, locale), time: ltr(formatTimeOfDay(r.startMinutes), locale) })} · {fill(t.requests.persons, { n: r.persons })} ·{" "}
                {fill(t.requests.ref, { ref: ltr(r.reference, locale) })}
              </span>
            </span>
            <span className="text-caption">
              <span className="font-semibold" data-testid="partner-request-status">
                {t.status[r.status]}
              </span>
              {r.partnerTotalCents !== null && <span className="ms-2">{ownerAmount(r.partnerTotalCents, locale)}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function JobList({ items, locale, t, testId }: { items: PartnerJobView[]; locale: PartnerLocale; t: PartnerMessages; testId: string }) {
  if (items.length === 0) return <p className={card}>{t.jobs.none}</p>;
  return (
    <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid={testId}>
      {items.map((j) => (
        <li key={j.id} data-testid="partner-job-row" data-ref={j.reference}>
          <Link href={`/partenaire/interventions/${j.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3 hover:bg-surface-2 md:p-4">
            <span>
              <span className="block font-semibold">
                <bdi>{j.title}</bdi>
              </span>
              <span className="block text-caption text-ink-muted">
                {j.serviceDate && <>{ownerDate(j.serviceDate, locale)} · {ltr(j.window ?? "", locale)} · </>}
                {[j.address.residence, j.address.lot].filter(Boolean).join(" · ")} · {fill(t.requests.ref, { ref: ltr(j.reference, locale) })}
              </span>
            </span>
            <span className="text-caption">
              <span className="font-semibold">{t.jobs.status[j.status as keyof typeof t.jobs.status]}</span>
              {j.partnerTotalCents !== null && <span className="ms-2">{ownerAmount(j.partnerTotalCents, locale)}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

async function Content() {
  const { viewer, locale, t, access, organizationName, partnerName } = await partnerContext("/partenaire");
  const [d, jobs] = await Promise.all([partnerRequests(viewer, locale), partnerJobs(viewer)]);
  return (
    <PartnerFrame
      locale={locale}
      t={t}
      active="requests"
      here="/partenaire"
      title={fill(t.requests.hello, { name: access.user.name.split(" ")[0] })}
      intro={fill(t.requests.intro, { org: organizationName, partner: partnerName })}
    >
      <section className={`${card} mb-6`} aria-labelledby="due">
        <h2 id="due" className="text-caption text-ink-muted">
          {t.requests.due}
        </h2>
        <p className="mt-1 text-title-l font-semibold" data-testid="partner-due">
          {ownerAmount(d.dueCents, locale)}
        </p>
        <p className="mt-1 text-caption text-ink-muted">{t.requests.dueHint}</p>
      </section>
      <section className="mb-6" aria-labelledby="to-answer">
        <h2 id="to-answer" className="mb-3 text-title-s font-semibold">
          {t.requests.toAnswer}
        </h2>
        <RequestList items={d.toAnswer} empty={t.requests.noneToAnswer} locale={locale} t={t} testId="partner-to-answer" />
      </section>
      <section className="mb-6" aria-labelledby="upcoming">
        <h2 id="upcoming" className="mb-3 text-title-s font-semibold">
          {t.requests.upcoming}
        </h2>
        <RequestList items={d.upcoming} empty={t.requests.noneUpcoming} locale={locale} t={t} testId="partner-upcoming" />
      </section>
      <section aria-labelledby="past">
        <h2 id="past" className="mb-3 text-title-s font-semibold">
          {t.requests.past}
        </h2>
        <RequestList items={d.past} empty={t.requests.nonePast} locale={locale} t={t} testId="partner-past" />
      </section>
      {(jobs.upcoming.length > 0 || jobs.past.length > 0) && (
        <section className="mt-8" aria-labelledby="jobs">
          <h2 id="jobs" className="mb-1 text-title-s font-semibold">
            {t.jobs.title}
          </h2>
          <p className="mb-3 text-caption text-ink-muted">{fill(t.jobs.intro, { org: organizationName })}</p>
          <h3 className="mb-2 font-semibold">{t.jobs.upcoming}</h3>
          <JobList items={jobs.upcoming} locale={locale} t={t} testId="partner-jobs-upcoming" />
          {jobs.past.length > 0 && (
            <>
              <h3 className="mt-4 mb-2 font-semibold">{t.jobs.past}</h3>
              <JobList items={jobs.past} locale={locale} t={t} testId="partner-jobs-past" />
            </>
          )}
        </section>
      )}
    </PartnerFrame>
  );
}
