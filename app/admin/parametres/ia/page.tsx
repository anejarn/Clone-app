import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { AiNotConfiguredBanner } from "@/components/admin/ai/AiBanner";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { aiProvider } from "@/lib/ai";
import { AI_MODELS, DEFAULT_MODEL, formatUsd } from "@/lib/ai/models";
import { formatDateTime } from "@/lib/format";
import { saveAiSettingsAction } from "./actions";
import { requireAdminPage } from "@/lib/server/authz";
import { AI_FEATURE_LABEL, AI_FEATURES, getAiSettings } from "@/lib/server/ai/settings";
import { aiUsageOverview } from "@/lib/server/ai/usage";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Intelligence artificielle");

const KIND_LABEL: Record<string, string> = {
  LISTING_TEXT: "Textes d'annonces",
  MESSAGE_TRANSLATION: "Traduction de messages",
  REVIEW_REPLY: "Réponses aux avis",
  DAILY_SUMMARY: "Résumé quotidien",
  MESSAGE_TO_TASK: "Message → panne",
};
const STATUS_LABEL: Record<string, string> = { PENDING: "en cours", OK: "réussie", ERROR: "échec", REFUSED: "refusée (quota)" };
const card = "rounded-lg border border-line bg-white p-4 md:p-6";
const nf = (n: number) => n.toLocaleString("fr-FR");

/** Paramètres → IA (ADMIN, Lot 13): switches per feature, quotas, model, data-transfer notice, this month's use. */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const access = await requireAdminPage("/admin/parametres");
  const [s, usage] = await Promise.all([getAiSettings(access.organizationId), aiUsageOverview(access.organizationId)]);
  const provider = aiProvider();
  return (
    <AdminPage
      title="Intelligence artificielle"
      intro={
        <>
          <Link href="/admin/parametres" className="underline underline-offset-2">
            Paramètres
          </Link>{" "}
          · L&apos;IA propose, un associé valide tout ce qui engage l&apos;argent ou la réputation. Tout est désactivé par défaut et chaque demande est journalisée.
        </>
      }
    >
      <div className="space-y-6">
        {!provider.configured && <AiNotConfiguredBanner />}
        {provider.name === "mock" && (
          <p role="note" className="rounded-lg border-2 border-error bg-white p-4 font-medium text-error" data-testid="ai-mock-banner">
            Fournisseur de test (AI_PROVIDER=mock) : les réponses sont simulées localement, rien n&apos;est envoyé. Ne jamais l&apos;utiliser avec de vraies données.
          </p>
        )}

        <section aria-labelledby="notice-title" className={card} data-testid="ai-transfer-notice">
          <h2 id="notice-title" className="mb-2 text-title-s font-semibold">
            Notice : transfert de données hors du Maroc
          </h2>
          <div className="space-y-2 text-ink-muted">
            <p>
              Le fournisseur choisi est <strong className="text-ink">DeepSeek</strong> (société chinoise) : les textes envoyés sont traités en Chine, pays qui n&apos;offre pas un niveau de
              protection reconnu adéquat au sens de la loi 09-08. C&apos;est un transfert de données hors du Maroc qui demande une autorisation de la CNDP (ou une exception prévue
              par la loi) <strong className="text-ink">avant toute utilisation avec de vraies données</strong> (docs/CNDP.md).
            </p>
            <p>
              Envoyé, au strict minimum : le texte à traiter (fiche publique du logement, message, avis) et, pour le résumé, des chiffres agrégés et les noms des logements. Avant
              l&apos;envoi, l&apos;application remplace par des marqueurs : noms des voyageurs et des propriétaires, téléphones, e-mails, adresses exactes, codes d&apos;accès, mots de
              passe Wi-Fi, numéros de pièces d&apos;identité, liens, longs numéros. Jamais envoyé : pièces d&apos;identité, fiches de police, montants des propriétaires, codes.
            </p>
            <p>Le journal ci-dessous garde qui a demandé quoi, les jetons et le coût, jamais les textes.</p>
          </div>
        </section>

        <section aria-labelledby="ai-settings-title" className={card}>
          <h2 id="ai-settings-title" className="mb-3 text-title-s font-semibold">
            Réglages
          </h2>
          <ActionForm action={saveAiSettingsAction} submit="Enregistrer les réglages" testId="ai-settings-form" className="space-y-4">
            <label className="flex items-start gap-2 font-medium">
              <input type="checkbox" name="noticeAccepted" defaultChecked={!!s.noticeAcceptedAt} className="mt-1 size-4" />
              <span>
                J&apos;ai lu la notice de transfert de données et l&apos;organisation en assume la responsabilité.
                {s.noticeAcceptedAt && <span className="block text-caption text-ink-muted">Acceptée le {formatDateTime(s.noticeAcceptedAt)}.</span>}
              </span>
            </label>
            <fieldset className="space-y-2">
              <legend className="mb-1 font-semibold">Fonctions</legend>
              {AI_FEATURES.map((f) => (
                <label key={f} className="flex items-center gap-2">
                  <input type="checkbox" name={f} defaultChecked={s[f]} className="size-4" />
                  {AI_FEATURE_LABEL[f]}
                </label>
              ))}
              <label className="flex items-center gap-2 pl-6">
                <input type="checkbox" name="dailySummaryEmail" defaultChecked={s.dailySummaryEmail} className="size-4" />
                Envoyer aussi le résumé quotidien par e-mail aux associés
              </label>
            </fieldset>
            <div className="grid gap-4 md:grid-cols-3">
              <label className="block">
                <span className={labelClass}>Requêtes par mois (quota)</span>
                <input name="monthlyRequestQuota" inputMode="numeric" defaultValue={s.monthlyRequestQuota} className={fieldClass} />
              </label>
              <label className="block">
                <span className={labelClass}>Jetons par mois (quota)</span>
                <input name="monthlyTokenQuota" inputMode="numeric" defaultValue={s.monthlyTokenQuota} className={fieldClass} />
              </label>
              <label className="block">
                <span className={labelClass}>Modèle</span>
                <select name="model" defaultValue={s.model ?? ""} className={fieldClass}>
                  <option value="">Par défaut ({provider.defaultModel || DEFAULT_MODEL})</option>
                  {Object.entries(AI_MODELS).map(([id, m]) => (
                    <option key={id} value={id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </ActionForm>
        </section>

        <section aria-labelledby="ai-usage-title" className={card} data-testid="ai-usage">
          <h2 id="ai-usage-title" className="mb-3 text-title-s font-semibold">
            Utilisation ce mois-ci
          </h2>
          <p data-testid="ai-usage-month">
            {nf(usage.month.requests)} / {nf(s.monthlyRequestQuota)} requêtes · {nf(usage.month.tokens)} / {nf(s.monthlyTokenQuota)} jetons · coût réel {formatUsd(usage.month.costMicroUsd)}
          </p>
          <p className="mt-1 text-caption text-ink-muted">Coût calculé avec les tarifs publics du fournisseur (en dollars, à vérifier sur sa page de tarifs) ; la facture du fournisseur fait foi.</p>
          {usage.byKind.length > 0 && (
            <ul className="mt-3 list-disc pl-5">
              {usage.byKind.map((k) => (
                <li key={k.kind}>
                  {KIND_LABEL[k.kind]} : {nf(k.requests)} requêtes, {nf(k.tokens)} jetons, {formatUsd(k.costMicroUsd)}
                </li>
              ))}
            </ul>
          )}
          <h3 className="mb-2 mt-5 font-semibold">Journal (30 dernières demandes)</h3>
          {usage.recent.length === 0 ? (
            <p className="text-ink-muted">Aucune demande.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-caption" data-testid="ai-journal">
                <thead>
                  <tr className="border-b border-line">
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Fonction</th>
                    <th className="py-2 pr-3">Par</th>
                    <th className="py-2 pr-3">Résultat</th>
                    <th className="py-2 pr-3">Jetons</th>
                    <th className="py-2 pr-3">Coût</th>
                    <th className="py-2">Masqués</th>
                  </tr>
                </thead>
                <tbody>
                  {usage.recent.map((r) => (
                    <tr key={r.id} className="border-b border-line last:border-0">
                      <td className="py-2 pr-3">{formatDateTime(r.createdAt)}</td>
                      <td className="py-2 pr-3">{KIND_LABEL[r.kind]}</td>
                      <td className="py-2 pr-3">{r.actor}</td>
                      <td className="py-2 pr-3">
                        {STATUS_LABEL[r.status]}
                        {r.errorCode && r.status !== "REFUSED" ? ` (${r.errorCode})` : ""}
                      </td>
                      <td className="py-2 pr-3">{nf(r.promptTokens + r.completionTokens)}</td>
                      <td className="py-2 pr-3">{formatUsd(r.costMicroUsd)}</td>
                      <td className="py-2">{r.redactions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </AdminPage>
  );
}
