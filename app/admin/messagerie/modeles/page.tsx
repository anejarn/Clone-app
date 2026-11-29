import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { DefaultTemplatesButton, ListingAutoForm } from "@/components/admin/messaging/MessagingPanels";
import { MessagingTabs } from "@/components/admin/messaging/MessagingTabs";
import { TEMPLATE_CHANNEL_LABEL, TRIGGER_LABEL } from "@/lib/messaging/labels";
import { DEFAULT_SEND_MINUTES } from "@/lib/messaging/schedule";
import { formatTimeOfDay } from "@/lib/operations/schedule";
import { requireAdminPage } from "@/lib/server/authz";
import { toSendCount } from "@/lib/server/messaging/auto";
import { unreadCount } from "@/lib/server/messaging/inbox";
import { listingAutoSettings, listTemplates } from "@/lib/server/messaging/templates";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Modèles de messages");

/**
 * Templates (Lot 8, associés): the automatic messages of a stay — one per moment, in French, Spanish and English (a
 * missing language falls back to French), with its time and channel — and the replies of the composer; then, per
 * home, which automatic messages its guests get.
 */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const access = await requireAdminPage("/admin/messagerie");
  const [{ auto, replies }, homes, toSend, unread] = await Promise.all([listTemplates(access.organizationId), listingAutoSettings(access.organizationId), toSendCount(access.organizationId), unreadCount(access.organizationId)]);
  const missing = auto.filter((a) => !a.template).length;

  return (
    <AdminPage title="Modèles et messages automatiques" intro="Les messages envoyés avant, pendant et après chaque séjour, dans la langue du voyageur, et les réponses toutes prêtes.">
      <MessagingTabs current="templates" toSend={toSend} unread={unread} />
      {(missing > 0 || replies.length === 0) && (
        <div className="mb-6 rounded-lg border border-line bg-white p-4">
          <p className="mb-3">Des modèles manquent : partez des modèles Sigma (français, espagnol, anglais), puis adaptez-les.</p>
          <DefaultTemplatesButton />
        </div>
      )}
      <section aria-labelledby="auto-title">
        <h2 id="auto-title" className="text-title-m font-semibold">
          Messages automatiques
        </h2>
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
          {auto.map(({ trigger, template: t }) => (
            <li key={trigger} className="flex flex-col gap-1 p-3 md:flex-row md:items-center md:justify-between md:px-4" data-testid="auto-template" data-trigger={trigger}>
              <div>
                <p className="font-semibold">{TRIGGER_LABEL[trigger]}</p>
                <p className="text-caption text-ink-muted">
                  {t
                    ? `${t.name} · ${t.enabled ? "actif" : "désactivé"} · ${trigger === "BOOKING_CONFIRMED" ? "à la réservation" : `à ${formatTimeOfDay(t.sendAtMinutes ?? DEFAULT_SEND_MINUTES[trigger] ?? 600)}`} · ${TEMPLATE_CHANNEL_LABEL[t.channel]} · ${["fr", "es", "en"].filter((l) => t.bodies[l as "fr"]).join(", ").toUpperCase()}`
                    : "Aucun modèle : rien n'est envoyé à ce moment-là."}
                </p>
              </div>
              {t ? (
                <Link href={`/admin/messagerie/modeles/${t.id}`} className="font-semibold underline underline-offset-2">
                  Modifier
                </Link>
              ) : (
                <Link href={`/admin/messagerie/modeles/nouveau?moment=${trigger}`} className="font-semibold underline underline-offset-2">
                  Créer
                </Link>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="replies-title" className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="replies-title" className="text-title-m font-semibold">
            Réponses toutes prêtes
          </h2>
          <Link href="/admin/messagerie/modeles/nouveau" className="font-semibold underline underline-offset-2">
            Ajouter une réponse
          </Link>
        </div>
        {replies.length === 0 ? (
          <p className="mt-3 rounded-lg border border-line bg-white p-5 text-ink-muted">Aucune réponse enregistrée.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
            {replies.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 p-3 md:px-4">
                <span className="font-semibold">{t.name}</span>
                <Link href={`/admin/messagerie/modeles/${t.id}`} className="font-semibold underline underline-offset-2">
                  Modifier
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="homes-title" className="mt-8">
        <h2 id="homes-title" className="text-title-m font-semibold">
          Par bien
        </h2>
        <p className="mt-1 text-ink-muted">Décochez un bien pour couper tous ses messages automatiques, ou un moment pour ce bien seulement. Les séjours déjà planifiés suivent au prochain passage du traitement en arrière-plan (10 minutes au plus).</p>
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
          {homes.map((h) => (
            <li key={h.id}>
              <ListingAutoForm listing={h} />
            </li>
          ))}
        </ul>
      </section>
    </AdminPage>
  );
}
