import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { card, PartnerFallback, PartnerFrame } from "@/components/partner/PartnerFrame";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { ltr, ownerAmount, ownerDate } from "@/lib/i18n/bidi";
import { fill } from "@/lib/i18n/partner";
import { partnerContext } from "@/lib/server/partner/context";
import { partnerJob } from "@/lib/server/resident/partner";
import { ID_RE } from "@/lib/server/schemas";
import { completeJobAction } from "../../actions";

export const metadata: Metadata = { title: "Intervention" };

/**
 * A job at a resident's given to the partner (V2-6): where, when, the problem and the resident's photos, the planned
 * work, the partner's price; confirm it done with photos. Never the sale price, the margin or the resident's contact.
 */
export default function Page({ params }: PageProps<"/partenaire/interventions/[id]">) {
  return (
    <Suspense fallback={<PartnerFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const here = `/partenaire/interventions/${ID_RE.test(id) ? id : ""}`;
  const { viewer, locale, t, organizationName } = await partnerContext(here);
  const j = ID_RE.test(id) ? await partnerJob(viewer, id) : null;
  const k = t.jobs;
  const back = (
    <p className="mb-4">
      <Link href="/partenaire" className="font-semibold underline underline-offset-2">
        {k.back}
      </Link>
    </p>
  );
  if (!j) {
    return (
      <PartnerFrame locale={locale} t={t} active="requests" here={here} title={k.notFound}>
        {back}
        <p className={card}>{k.notFoundText}</p>
      </PartnerFrame>
    );
  }
  const photo = (pid: string) => `/partenaire/interventions/${j.id}/photos/${pid}`;
  return (
    <PartnerFrame locale={locale} t={t} active="requests" here={here} title={j.title} intro={fill(k.ref, { ref: ltr(j.reference, locale) })}>
      {back}
      <section className={`${card} mb-6`}>
        <p className="text-title-s font-semibold" data-testid="partner-job-status">
          {k.status[j.status as keyof typeof k.status]}
        </p>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-ink-muted">{k.when}</dt>
          <dd>{j.serviceDate ? `${ownerDate(j.serviceDate, locale)} · ${ltr(j.window ?? "", locale)}` : "—"}</dd>
          <dt className="text-ink-muted">{k.where}</dt>
          <dd>
            {j.address.residence}, {j.address.street} {j.address.city}
            {j.address.lot && ` · ${j.address.lot}`}
          </dd>
          <dt className="text-ink-muted">{k.resident}</dt>
          <dd>{j.residentFirstName ?? "—"}</dd>
          <dt className="text-ink-muted">{k.price}</dt>
          <dd className="font-semibold" data-testid="partner-job-price">
            {j.partnerTotalCents !== null ? ownerAmount(j.partnerTotalCents, locale) : "—"}
          </dd>
        </dl>
        <p className="mt-3 text-caption text-ink-muted">{fill(k.noContact, { org: organizationName })}</p>
      </section>
      {j.description && (
        <section className={`${card} mb-6`}>
          <h2 className="text-title-s font-semibold">{k.description}</h2>
          <p className="mt-2 whitespace-pre-line">{j.description}</p>
          {j.requestPhotos.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label={k.photos}>
              {j.requestPhotos.map((p) => (
                <li key={p}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- private file served by the portal's route */}
                  <img src={photo(p)} alt={k.photos} className="size-24 rounded-sm object-cover" />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {j.items.length > 0 && (
        <section className={`${card} mb-6`}>
          <h2 className="text-title-s font-semibold">{k.items}</h2>
          <ul className="mt-2 list-disc ps-5">
            {j.items.map((i, n) => (
              <li key={n}>
                <bdi>{i.label}</bdi> × {i.quantity}
              </li>
            ))}
          </ul>
        </section>
      )}
      {j.workPhotos.length > 0 && (
        <section className={`${card} mb-6`}>
          <h2 className="text-title-s font-semibold">{k.workPhotos}</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {j.workPhotos.map((p) => (
              <li key={p}>
                {/* eslint-disable-next-line @next/next/no-img-element -- private file served by the portal's route */}
                <img src={photo(p)} alt={k.workPhotos} className="size-24 rounded-sm object-cover" />
              </li>
            ))}
          </ul>
          {j.workNote && <p className="mt-2 whitespace-pre-line">{j.workNote}</p>}
        </section>
      )}
      {j.canComplete && (
        <ActionForm action={completeJobAction.bind(null, j.id)} submit={k.complete} confirmText={k.confirmComplete} className={`${card} space-y-3`} testId="partner-job-complete">
          <label className="block">
            <span className={labelClass}>{k.note}</span>
            <textarea name="note" maxLength={4000} rows={3} className={`${fieldClass} h-auto py-2`} />
          </label>
          <label className="block">
            <span className={labelClass}>{k.addPhotos}</span>
            <input type="file" name="photos" required accept="image/jpeg,image/png,image/webp" multiple className="block w-full text-caption" />
          </label>
        </ActionForm>
      )}
    </PartnerFrame>
  );
}
