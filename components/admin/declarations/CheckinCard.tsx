import { ClipboardCheck } from "lucide-react";
import { CHECKIN_STATUS_BADGE, CHECKIN_STATUS_LABEL } from "@/lib/checkin/status";
import { LOCALE_INFO, isGuestLocale } from "@/lib/i18n/locales";
import type { TeamCheckin } from "@/lib/server/checkin/team";
import { ValidateCheckinButton } from "./StayActions";

/**
 * A stay's online check-in for the team (Lot 9a): status, estimated arrival time, the fiches received online still to
 * check, the house rules signed (text, language, hash; the typed name, IP hash and browser for associés only) and
 * « Valider l'enregistrement ». Server component; the button is a client one.
 */
export function CheckinStatusBadge({ status }: { status: keyof typeof CHECKIN_STATUS_LABEL }) {
  return (
    <span className={`inline-flex rounded-pill px-2.5 py-0.5 text-caption font-semibold ${CHECKIN_STATUS_BADGE[status]}`} data-testid="checkin-status" data-status={status}>
      {CHECKIN_STATUS_LABEL[status]}
    </span>
  );
}

export function CheckinCard({ checkin, scope, writable }: { checkin: TeamCheckin | null; scope: { bookingId: string } | { taskId: string }; writable: boolean }) {
  const status = checkin?.status ?? "NOT_STARTED";
  const canValidate = writable && !!checkin && status !== "VALIDATED";
  return (
    <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="checkin-title" data-testid="checkin-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="checkin-title" className="flex items-center gap-2 text-title-s font-semibold">
          <ClipboardCheck className="size-5 text-brand" aria-hidden="true" />
          Enregistrement en ligne
        </h2>
        <CheckinStatusBadge status={status} />
      </div>
      {!checkin ? (
        <p className="mt-2 text-ink-muted">Le voyageur n&apos;a pas commencé son enregistrement en ligne (lien envoyé avec le message J-3, depuis le guide d&apos;accueil).</p>
      ) : (
        <div className="mt-3 space-y-3">
          <dl className="grid gap-x-6 gap-y-1 text-body sm:grid-cols-2">
            <div>
              <dt className="inline text-ink-muted">Heure d&apos;arrivée estimée : </dt>
              <dd className="inline font-semibold" data-testid="checkin-arrival">
                {checkin.arrivalTime ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="inline text-ink-muted">Fiches reçues en ligne : </dt>
              <dd className="inline">
                {checkin.onlineFiches}
                {checkin.pendingFiches > 0 && <span className="ml-1 font-semibold text-[#8a4b00]">({checkin.pendingFiches} à vérifier)</span>}
              </dd>
            </div>
            {checkin.submittedAt && (
              <div>
                <dt className="inline text-ink-muted">Envoyé le </dt>
                <dd className="inline">{checkin.submittedAt}</dd>
              </div>
            )}
            {checkin.validatedAt && (
              <div>
                <dt className="inline text-ink-muted">Validé le </dt>
                <dd className="inline">
                  {checkin.validatedAt}
                  {checkin.validatedBy && ` par ${checkin.validatedBy}`}
                </dd>
              </div>
            )}
          </dl>
          {checkin.signature && (
            <details className="rounded-md border border-line-soft p-3" data-testid="checkin-signature">
              <summary className="cursor-pointer font-semibold">
                Règlement intérieur signé le {checkin.signature.signedAt}
                {!checkin.signature.rulesUnchanged && <span className="ml-2 text-caption font-semibold text-error">(le règlement a changé depuis)</span>}
              </summary>
              <dl className="mt-2 space-y-1 text-caption">
                {checkin.signature.evidence && (
                  <>
                    <div>
                      <dt className="inline text-ink-muted">Nom tapé (signature) : </dt>
                      <dd className="inline font-semibold" data-testid="checkin-signer">
                        {checkin.signature.evidence.fullName}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline text-ink-muted">Adresse IP : </dt>
                      <dd className="inline">{checkin.signature.evidence.ipRecorded ? "empreinte enregistrée (l'adresse elle-même n'est pas conservée)" : "non disponible"}</dd>
                    </div>
                    <div>
                      <dt className="inline text-ink-muted">Navigateur : </dt>
                      <dd className="inline break-all">{checkin.signature.evidence.userAgent || "—"}</dd>
                    </div>
                  </>
                )}
                <div>
                  <dt className="inline text-ink-muted">Langue : </dt>
                  <dd className="inline">{isGuestLocale(checkin.signature.rulesLocale) ? LOCALE_INFO[checkin.signature.rulesLocale].frenchName : checkin.signature.rulesLocale}</dd>
                </div>
                <div>
                  <dt className="inline text-ink-muted">Empreinte SHA-256 du texte signé : </dt>
                  <dd className="inline break-all font-mono">{checkin.signature.rulesHash}</dd>
                </div>
              </dl>
              <p className="mt-2 whitespace-pre-line rounded-sm bg-surface-2 p-2 text-caption">{checkin.signature.rulesText || "(aucune règle particulière)"}</p>
              <p className="mt-2 text-caption text-ink-muted">Valeur de la signature électronique à valider par l&apos;avocat de Sigma (loi 53-05).</p>
            </details>
          )}
          {checkin.pendingFiches > 0 && (
            <p className="text-caption text-ink-muted">
              Vérifiez chaque fiche « reçue en ligne » d&apos;après la pièce d&apos;identité (à l&apos;arrivée ou sur la photo), corrigez-la si besoin, puis validez :
              avant la validation, ces fiches ne sont ni exportées, ni déclarées, et la taxe de séjour ne peut pas être clôturée.
            </p>
          )}
          {canValidate && <ValidateCheckinButton scope={scope} />}
        </div>
      )}
    </section>
  );
}
