import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { DeleteGuestFlagButton, EraseForm, RetentionDaysForm } from "@/components/admin/guest-flags/GuestFlagForms";
import { formatDate, formatDateTime, pluralize } from "@/lib/format";
import { GUEST_FLAG_CATEGORY_LABEL, GUEST_FLAG_NOTICE } from "@/lib/guest-flags/form";
import { guestFlagRetention, listGuestFlags } from "@/lib/server/admin/guest-flags";
import { requireAdminPage } from "@/lib/server/authz";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Voyageurs signalés");

const card = "rounded-lg border border-line bg-white p-4 md:p-6";

/**
 * Voyageurs signalés (Lot 9c, associés only): the organization's internal list of guests with a problem, made from a
 * stay's page (« Signaler ce voyageur »), with the erasure on request and the retention setting. The provisional
 * loi 09-08 notice is shown first.
 */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const access = await requireAdminPage("/admin/voyageurs-signales");
  const [flags, days] = await Promise.all([listGuestFlags(access), guestFlagRetention(access.organizationId)]);
  return (
    <AdminPage title="Voyageurs signalés" intro="Liste interne des voyageurs avec qui un problème s'est produit, pour prévenir l'équipe si l'un d'eux réserve à nouveau.">
      <div className="space-y-8">
        <p role="note" className="rounded-lg border-2 border-error bg-white p-4 text-error" data-testid="guest-flag-notice">
          <strong>Loi 09-08 — </strong>
          {GUEST_FLAG_NOTICE}
        </p>
        <p className="text-ink-muted">
          Pour inscrire un voyageur, ouvrez sa réservation (Réservations → la réservation → « Signaler ce voyageur »). Une nouvelle réservation avec le même e-mail ou le même téléphone affiche un
          avertissement sur sa page et dans le tableau de bord. Ni l&apos;e-mail ni le téléphone ne sont conservés en clair : seule une empreinte permet de reconnaître le voyageur.
        </p>
        <section aria-labelledby="flags-title" className="space-y-3">
          <h2 id="flags-title" className="text-title-m font-semibold">
            {pluralize(flags.length, "inscription", "inscriptions")}
          </h2>
          {flags.length === 0 ? (
            <p className="text-ink-muted" data-testid="guest-flags-empty">
              Aucun voyageur inscrit.
            </p>
          ) : (
            <ul className="space-y-3" data-testid="guest-flag-list">
              {flags.map((f) => (
                <li key={f.id} className={card} data-testid="guest-flag">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 font-semibold">
                        <ShieldAlert className="size-4 text-error" aria-hidden="true" />
                        {GUEST_FLAG_CATEGORY_LABEL[f.category]} · le {formatDate(f.incidentDate)}
                      </p>
                      <p className="text-caption text-ink-muted">
                        Inscrit par {f.authorName ?? "un ancien associé"} le {formatDateTime(f.createdAt)}
                        {f.booking && (
                          <>
                            {" · "}
                            <Link href={`/admin/reservations/${f.booking.id}`} className="underline underline-offset-2">
                              {f.booking.guestName ?? "Voyageur"} · {f.booking.listingTitle}, du {formatDate(f.booking.checkIn)} au {formatDate(f.booking.checkOut)}
                            </Link>
                          </>
                        )}
                      </p>
                    </div>
                    <DeleteGuestFlagButton flagId={f.id} />
                  </div>
                  <p className="mt-2 whitespace-pre-line">{f.note ?? "Note illisible (clé de chiffrement inconnue)."}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="erase-title" className={`${card} space-y-3`}>
          <h2 id="erase-title" className="text-title-s font-semibold">
            Droit à l&apos;effacement
          </h2>
          <p className="text-ink-muted">Un voyageur demande l&apos;effacement de ses données : tapez son e-mail ou son téléphone, toutes ses inscriptions sont supprimées. Ce que vous tapez n&apos;est pas conservé.</p>
          <EraseForm />
        </section>
        <section aria-labelledby="retention-title" className={`${card} space-y-3`}>
          <h2 id="retention-title" className="text-title-s font-semibold">
            Conservation
          </h2>
          <p className="text-ink-muted">
            Chaque inscription est supprimée automatiquement ce nombre de jours après la date du fait (tâche quotidienne du traitement en arrière-plan). Par défaut 730 jours (deux ans) :{" "}
            <strong>valeur provisoire, à confirmer par l&apos;avocat.</strong>
          </p>
          <RetentionDaysForm days={days} />
        </section>
      </div>
    </AdminPage>
  );
}
