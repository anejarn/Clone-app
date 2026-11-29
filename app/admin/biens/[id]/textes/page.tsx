import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { AiUnavailableNote } from "@/components/admin/ai/AiBanner";
import { ListingTabs } from "@/components/admin/guide/ListingTabs";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { acceptListingDraftAction, draftListingTextsAction, rejectListingDraftAction } from "@/app/admin/biens/ai-actions";
import { AI_LANGUAGE_LABEL, AI_LANGUAGES } from "@/lib/ai/languages";
import { formatDateTime } from "@/lib/format";
import { INSTRUCTIONS_MAX, listingDrafts } from "@/lib/server/ai/listing";
import { aiAvailability } from "@/lib/server/ai/settings";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { ID_RE } from "@/lib/server/schemas";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Textes du bien (IA)");

const card = "rounded-lg border border-line bg-white p-4 md:p-6";
const area = "min-h-32 w-full rounded-sm border border-ink-faint bg-white px-3 py-2 outline-none focus:border-ink focus:ring-1 focus:ring-ink";
const label = (l: string) => AI_LANGUAGE_LABEL[l as keyof typeof AI_LANGUAGE_LABEL] ?? l;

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
  const { id } = await params;
  const l = ID_RE.test(id) ? await db.listing.findFirst({ where: { id, organizationId: access.organizationId, category: "HOME" }, select: { id: true, title: true } }) : null;
  if (!l) notFound();
  const [available, drafts] = await Promise.all([aiAvailability(access.organizationId, "listingText"), listingDrafts(access, l.id)]);
  return (
    <AdminPage
      title={l.title}
      intro={
        <>
          <Link href="/admin/biens" className="underline underline-offset-2">
            Biens
          </Link>{" "}
          · Textes de l&apos;annonce proposés par l&apos;IA : rien n&apos;est publié sans votre validation.
        </>
      }
    >
      <div className="space-y-5">
        <ListingTabs listingId={l.id} current="textes" />
        <section aria-labelledby="ai-draft-title" className={card}>
          <h2 id="ai-draft-title" className="mb-3 text-title-s font-semibold">
            Demander un texte
          </h2>
          {!available.ok ? (
            <AiUnavailableNote reason={available.reason} />
          ) : (
            <ActionForm action={draftListingTextsAction.bind(null, l.id)} submit="Proposer les textes" testId="ai-listing-form" className="space-y-4">
              <fieldset>
                <legend className="mb-1 font-semibold">Quoi</legend>
                <label className="mr-4 inline-flex items-center gap-2">
                  <input type="radio" name="mode" value="translate" defaultChecked className="size-4" /> Traduire le texte français de la fiche
                </label>
                <label className="inline-flex items-center gap-2">
                  <input type="radio" name="mode" value="write" className="size-4" /> Rédiger un nouveau texte
                </label>
              </fieldset>
              <fieldset>
                <legend className="mb-1 font-semibold">Langues</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {AI_LANGUAGES.map((code) => (
                    <label key={code} className="inline-flex items-center gap-2">
                      <input type="checkbox" name="locale" value={code} defaultChecked={code === "en"} className="size-4" /> {AI_LANGUAGE_LABEL[code]}
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="block">
                <span className={labelClass}>Consignes (facultatif : ton, points forts à mettre en avant)</span>
                <input name="instructions" maxLength={INSTRUCTIONS_MAX} className={fieldClass} />
              </label>
              <p className="text-caption text-ink-muted">Envoyé : titre, description, type, quartier, capacité et équipements. Jamais l&apos;adresse, le propriétaire ni les codes.</p>
            </ActionForm>
          )}
        </section>

        <section aria-labelledby="ai-pending-title" className="space-y-3">
          <h2 id="ai-pending-title" className="text-title-m font-semibold">
            À relire ({drafts.pending.length})
          </h2>
          {drafts.pending.length === 0 && <p className="text-ink-muted">Aucun brouillon à relire.</p>}
          {drafts.pending.map((d) => (
            <article key={d.id} className={card} data-testid="ai-listing-draft" data-locale={d.locale}>
              <p className="mb-2 text-caption text-ink-muted">
                {label(d.locale)} · proposé le {formatDateTime(d.createdAt)}
                {d.locale === "fr" && " · accepté, il remplace le titre et la description de la fiche"}
              </p>
              <ActionForm action={acceptListingDraftAction.bind(null, d.id)} submit="Accepter ce texte" variant="primary" className="space-y-3">
                <label className="block">
                  <span className={labelClass}>Titre</span>
                  <input name="title" defaultValue={d.title} maxLength={120} className={fieldClass} dir={d.locale === "ar" ? "rtl" : undefined} lang={d.locale} />
                </label>
                <label className="block">
                  <span className={labelClass}>Description</span>
                  <textarea name="description" defaultValue={d.description} maxLength={5000} rows={8} className={area} dir={d.locale === "ar" ? "rtl" : undefined} lang={d.locale} />
                </label>
              </ActionForm>
              <div className="mt-2">
                <ActionForm action={rejectListingDraftAction.bind(null, d.id)} submit="Rejeter" variant="outline" />
              </div>
            </article>
          ))}
        </section>

        <section aria-labelledby="ai-validated-title" className={card}>
          <h2 id="ai-validated-title" className="mb-3 text-title-s font-semibold">
            Textes validés par langue
          </h2>
          {drafts.validated.length === 0 ? (
            <p className="text-ink-muted">Aucun texte validé.</p>
          ) : (
            <ul className="space-y-4" data-testid="ai-validated">
              {drafts.validated.map((d) => (
                <li key={d.id} lang={d.locale} dir={d.locale === "ar" ? "rtl" : undefined}>
                  <p className="text-caption text-ink-muted" dir="ltr" lang="fr">
                    {label(d.locale)} · validé le {d.reviewedAt ? formatDateTime(d.reviewedAt) : "—"}
                  </p>
                  <p className="font-semibold">{d.title}</p>
                  <p className="whitespace-pre-line">{d.description}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AdminPage>
  );
}
