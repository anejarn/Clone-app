import { FileText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { card, OwnerFallback, OwnerFrame } from "@/components/owner/OwnerFrame";
import { ownerAmount, ownerDate, ownerInstantDate } from "@/lib/i18n/bidi";
import { fill } from "@/lib/i18n/owner";
import { listOwnerDocuments } from "@/lib/server/owner/documents";
import { ownerContext } from "@/lib/server/owner/context";
import { ownerListings, ownerReceipts } from "@/lib/server/owner/portal";
import { OWNER_UPLOAD_KINDS } from "@/lib/server/owner/documents";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { todayInTimeZone } from "@/lib/dates";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import type { OwnerDocumentKind } from "@/lib/generated/prisma/enums";
import { addVaultDocumentAction } from "../actions";

const VAULT_ORDER: OwnerDocumentKind[] = ["MANDATE", "LICENSE", "INSURANCE", "CONTRACT", "OTHER"];

export const metadata: Metadata = { title: "Documents" };

/**
 * The owner's document vault (Lot 11, extending Lot 6b's documents): by kind (mandates, 80-14 authorisations,
 * insurance…, with their end of validity), the monthly statements, each home's compliance certificate, the receipts
 * of the homes' expenses, and a form to add their own document (insurance certificate…).
 */
export default function Page() {
  return (
    <Suspense fallback={<OwnerFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { viewer, locale, t } = await ownerContext("/proprietaire/documents");
  const [docs, receipts, homes] = await Promise.all([listOwnerDocuments(viewer.organizationId, viewer.userId), ownerReceipts(viewer), ownerListings(viewer)]);
  const today = todayInTimeZone(MARRAKECH_TIMEZONE).toISOString().slice(0, 10);
  const v = t.vault;
  return (
    <OwnerFrame locale={locale} t={t} active="documents" here="/proprietaire/documents" title={v.title} intro={v.intro}>
      <section aria-labelledby="shared">
        <h2 id="shared" className="mb-3 text-title-s font-semibold">
          {t.documents.shared}
        </h2>
        {docs.length === 0 ? (
          <p className={card}>{t.documents.none}</p>
        ) : (
          <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="owner-documents">
            {[...docs].sort((a, b) => VAULT_ORDER.indexOf(a.kind) - VAULT_ORDER.indexOf(b.kind)).map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 p-3 md:p-4">
                <span className="flex min-w-0 items-start gap-2">
                  <FileText className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block font-semibold">{d.title}</span>
                    <span className="block text-caption text-ink-muted">
                      {t.documents.kinds[d.kind]}
                      {d.listingTitle && ` · ${d.listingTitle}`} · {fill(t.documents.added, { date: ownerInstantDate(d.createdAt, locale) })}
                      {d.validUntil && ` · ${d.validUntil < today ? v.expired : fill(v.validUntil, { date: ownerDate(d.validUntil, locale) })}`}
                      {d.addedByOwner && ` · ${v.byYou}`}
                    </span>
                  </span>
                </span>
                <a href={`/api/owner-documents/${d.id}`} className="inline-flex h-10 items-center rounded-sm border border-ink px-3 font-semibold hover:bg-surface-2">
                  {t.common.open}
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="mt-8" aria-labelledby="vault-statements">
        <h2 id="vault-statements" className="mb-3 text-title-s font-semibold">
          {v.statements}
        </h2>
        <Link href="/proprietaire/releves" className="inline-flex h-10 items-center rounded-sm border border-ink px-3 font-semibold hover:bg-surface-2">
          {v.seeStatements}
        </Link>
      </section>
      {homes.length > 0 && (
        <section className="mt-8" aria-labelledby="certificates">
          <h2 id="certificates" className="mb-3 text-title-s font-semibold">
            {v.certificates}
          </h2>
          <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="owner-certificates">
            {homes.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 p-3 md:p-4">
                <span className="font-semibold">{fill(v.certificateOf, { title: h.title })}</span>
                <a href={`/api/compliance-certificates/${h.id}`} className="inline-flex h-10 items-center rounded-sm border border-ink px-3 font-semibold hover:bg-surface-2">
                  {t.common.download}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="mt-8" aria-labelledby="receipts">
        <h2 id="receipts" className="mb-3 text-title-s font-semibold">
          {t.documents.receipts}
        </h2>
        {receipts.length === 0 ? (
          <p className={card}>{t.documents.noReceipts}</p>
        ) : (
          <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="owner-receipts">
            {receipts.map((r) => (
              <li key={r.expenseId} className="flex flex-wrap items-center justify-between gap-2 p-3 md:p-4">
                <span className="min-w-0">
                  <span className="block font-semibold">{r.description}</span>
                  <span className="block text-caption text-ink-muted">
                    {ownerDate(r.date, locale)} · {r.listingTitle} · {r.reference} · {ownerAmount(r.amountCents, locale)}
                  </span>
                </span>
                <a href={`/api/finances/expenses/${r.expenseId}/receipt`} className="inline-flex h-10 items-center rounded-sm border border-ink px-3 font-semibold hover:bg-surface-2">
                  {t.common.open}
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={`mt-8 ${card}`} aria-labelledby="vault-add">
        <h2 id="vault-add" className="mb-3 text-title-s font-semibold">
          {v.add}
        </h2>
        <ActionForm action={addVaultDocumentAction} submit={v.add} label={v.add}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="v-kind" className={labelClass}>
                {v.kind}
              </label>
              <select id="v-kind" name="kind" defaultValue="INSURANCE" className={fieldClass}>
                {OWNER_UPLOAD_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t.documents.kinds[k]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="v-title" className={labelClass}>
                {v.docTitle}
              </label>
              <input id="v-title" name="title" required minLength={2} maxLength={160} className={fieldClass} />
            </div>
            <div>
              <label htmlFor="v-home" className={labelClass}>
                {v.home}
              </label>
              <select id="v-home" name="listingId" defaultValue="" className={fieldClass}>
                <option value="">{v.allHomes}</option>
                {homes.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="v-valid" className={labelClass}>
                {v.valid}
              </label>
              <input id="v-valid" name="validUntil" type="date" className={fieldClass} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="v-file" className={labelClass}>
                {v.file}
              </label>
              <input id="v-file" name="file" type="file" required accept="application/pdf,image/jpeg,image/png,image/webp" className="block w-full text-body" />
            </div>
          </div>
        </ActionForm>
      </section>
    </OwnerFrame>
  );
}
