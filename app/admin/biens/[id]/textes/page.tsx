import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { AiUnavailableNote } from "@/components/admin/ai/AiBanner";
import { ListingTabs } from "@/components/admin/guide/ListingTabs";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { acceptListingDraftAction, draftListingTextsAction, rejectListingDraftAction, saveListingTranslationsAction } from "@/app/admin/biens/ai-actions";
import { AI_LANGUAGES } from "@/lib/ai/languages";
import { GUEST_LOCALES, LOCALE_INFO } from "@/lib/i18n/locales";
import { fill, staffDateTime, staffMessages } from "@/lib/i18n/staff";
import { INSTRUCTIONS_MAX, listingDrafts, listingTranslations } from "@/lib/server/ai/listing";
import { aiAvailability } from "@/lib/server/ai/settings";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { ID_RE } from "@/lib/server/schemas";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Textes du bien (IA)");

const card = "rounded-lg border border-line bg-white p-4 md:p-6";
const area = "min-h-32 w-full rounded-sm border border-ink-faint bg-white px-3 py-2 outline-none focus:border-ink focus:ring-1 focus:ring-ink";

/** Biens → a home → « Textes (IA) » (Lot 13a): drafts written or translated by the AI, read and validated by an associé. */
export default function Page({ params }: PageProps<"/admin/biens/[id]/textes">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAdminPage("/admin/biens");
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale);
  const A = t.listings.ai;
  const label = (l: string) => (A.language as Record<string, string>)[l] ?? l;
  const { id } = await params;
  const l = ID_RE.test(id) ? await db.listing.findFirst({ where: { id, organizationId: access.organizationId, category: "HOME" }, select: { id: true, title: true } }) : null;
  if (!l) notFound();
  const [available, drafts, translations] = await Promise.all([aiAvailability(access.organizationId, "listingText"), listingDrafts(access, l.id), listingTranslations(access, l.id)]);
  const T = A.translations;
  const langName = (code: string) => (t.listings.guide.lang as Record<string, string>)[code] ?? code;
  return (
    <AdminPage
      title={l.title}
      locale={locale}
      intro={
        <>
          <Link href="/admin/biens" className="underline underline-offset-2">
            {t.titles.Biens}
          </Link>{" "}
          · {A.intro}
        </>
      }
    >
      <div className="space-y-5">
        <ListingTabs listingId={l.id} current="textes" t={t.listings.tabs} />
        <section aria-labelledby="ai-draft-title" className={card}>
          <h2 id="ai-draft-title" className="mb-3 text-title-s font-semibold">
            {A.ask}
          </h2>
          {!available.ok ? (
            <AiUnavailableNote reason={available.reason} t={A.note} />
          ) : (
            <ActionForm action={draftListingTextsAction.bind(null, l.id)} submit={A.propose} testId="ai-listing-form" className="space-y-4">
              <fieldset>
                <legend className="mb-1 font-semibold">{A.what}</legend>
                <label className="me-4 inline-flex items-center gap-2">
                  <input type="radio" name="mode" value="translate" defaultChecked className="size-4" /> {A.translate}
                </label>
                <label className="inline-flex items-center gap-2">
                  <input type="radio" name="mode" value="write" className="size-4" /> {A.write}
                </label>
              </fieldset>
              <fieldset>
                <legend className="mb-1 font-semibold">{A.languages}</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {AI_LANGUAGES.map((code) => (
                    <label key={code} className="inline-flex items-center gap-2">
                      <input type="checkbox" name="locale" value={code} defaultChecked={code === "en"} className="size-4" /> {A.language[code]}
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="block">
                <span className={labelClass}>{A.instructions}</span>
                <input name="instructions" maxLength={INSTRUCTIONS_MAX} className={fieldClass} />
              </label>
              <p className="text-caption text-ink-muted">{A.sent}</p>
            </ActionForm>
          )}
        </section>

        <section aria-labelledby="ai-pending-title" className="space-y-3">
          <h2 id="ai-pending-title" className="text-title-m font-semibold">
            {fill(A.pending, { n: drafts.pending.length })}
          </h2>
          {drafts.pending.length === 0 && <p className="text-ink-muted">{A.none}</p>}
          {drafts.pending.map((d) => (
            <article key={d.id} className={card} data-testid="ai-listing-draft" data-locale={d.locale}>
              <p className="mb-2 text-caption text-ink-muted">
                {label(d.locale)} · {fill(A.proposedOn, { date: staffDateTime(d.createdAt, locale) })}
                {d.locale === "fr" && A.replaces}
              </p>
              <ActionForm action={acceptListingDraftAction.bind(null, d.id)} submit={A.accept} variant="primary" className="space-y-3">
                <label className="block">
                  <span className={labelClass}>{A.title}</span>
                  <input name="title" defaultValue={d.title} maxLength={120} className={fieldClass} dir={d.locale === "ar" ? "rtl" : undefined} lang={d.locale} />
                </label>
                <label className="block">
                  <span className={labelClass}>{A.description}</span>
                  <textarea name="description" defaultValue={d.description} maxLength={5000} rows={8} className={area} dir={d.locale === "ar" ? "rtl" : undefined} lang={d.locale} />
                </label>
              </ActionForm>
              <div className="mt-2">
                <ActionForm action={rejectListingDraftAction.bind(null, d.id)} submit={A.reject} variant="outline" />
              </div>
            </article>
          ))}
        </section>

        <section aria-labelledby="ai-validated-title" className={card}>
          <h2 id="ai-validated-title" className="mb-3 text-title-s font-semibold">
            {A.validated}
          </h2>
          {drafts.validated.length === 0 ? (
            <p className="text-ink-muted">{A.noneValidated}</p>
          ) : (
            <ul className="space-y-4" data-testid="ai-validated">
              {drafts.validated.map((d) => (
                <li key={d.id} lang={d.locale} dir={d.locale === "ar" ? "rtl" : undefined}>
                  <p className="text-caption text-ink-muted" dir={locale === "ar" ? "rtl" : "ltr"} lang={locale}>
                    {label(d.locale)} · {fill(A.validatedOn, { date: d.reviewedAt ? staffDateTime(d.reviewedAt, locale) : "—" })}
                  </p>
                  <p className="font-semibold">{d.title}</p>
                  <p className="whitespace-pre-line">{d.description}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="translations-title" className={card} data-testid="listing-translations">
          <h2 id="translations-title" className="mb-1 text-title-s font-semibold">
            {T.heading}
          </h2>
          <p className="mb-4 text-ink-muted">
            {T.intro} {T.rules}
          </p>
          <ActionForm action={saveListingTranslationsAction.bind(null, l.id)} submit={T.save} variant="primary" className="space-y-4">
            {GUEST_LOCALES.filter((code) => code !== "fr").map((code) => (
              <fieldset key={code} className="space-y-2 rounded-sm border border-line-soft p-3">
                <legend className="px-1 font-semibold">{LOCALE_INFO[code].nativeName}</legend>
                <label className="block">
                  <span className={labelClass}>{fill(T.titleIn, { lang: langName(code) })}</span>
                  <input name={`title_${code}`} defaultValue={translations?.title[code] ?? ""} maxLength={120} className={fieldClass} lang={code} dir={LOCALE_INFO[code].dir} />
                </label>
                <label className="block">
                  <span className={labelClass}>{fill(T.descriptionIn, { lang: langName(code) })}</span>
                  <textarea name={`description_${code}`} defaultValue={translations?.description[code] ?? ""} maxLength={5000} rows={5} className={area} lang={code} dir={LOCALE_INFO[code].dir} />
                </label>
              </fieldset>
            ))}
          </ActionForm>
        </section>
      </div>
    </AdminPage>
  );
}
