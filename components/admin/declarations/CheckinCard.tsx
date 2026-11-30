import { ClipboardCheck } from "lucide-react";
import { CHECKIN_STATUS_BADGE, type CHECKIN_STATUS_LABEL } from "@/lib/checkin/status";
import { fill, STAFF_LOCALE_INFO, type StaffLocale, type StaffMessages } from "@/lib/i18n/staff";
import { LOCALE_INFO, isGuestLocale } from "@/lib/i18n/locales";
import type { TeamCheckin } from "@/lib/server/checkin/team";
import { ValidateCheckinButton } from "./StayActions";

/**
 * A stay's online check-in for the team (Lot 9a): status, estimated arrival time, the fiches received online still to
 * check, the house rules signed (text, language, hash; the typed name, IP hash and browser for associés only) and
 * « Valider l'enregistrement ». Server component; the button is a client one.
 */
export function CheckinStatusBadge({ status, t }: { status: keyof typeof CHECKIN_STATUS_LABEL; t: Record<keyof typeof CHECKIN_STATUS_LABEL, string> }) {
  return (
    <span className={`inline-flex rounded-pill px-2.5 py-0.5 text-caption font-semibold ${CHECKIN_STATUS_BADGE[status]}`} data-testid="checkin-status" data-status={status}>
      {t[status]}
    </span>
  );
}

export function CheckinCard({
  checkin,
  scope,
  writable,
  t,
  locale,
}: {
  checkin: TeamCheckin | null;
  scope: { bookingId: string } | { taskId: string };
  writable: boolean;
  t: StaffMessages["declarations"];
  locale: StaffLocale;
}) {
  const c = t.checkin;
  const status = checkin?.status ?? "NOT_STARTED";
  const canValidate = writable && !!checkin && status !== "VALIDATED";
  return (
    <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="checkin-title" data-testid="checkin-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="checkin-title" className="flex items-center gap-2 text-title-s font-semibold">
          <ClipboardCheck className="size-5 text-brand" aria-hidden="true" />
          {c.title}
        </h2>
        <CheckinStatusBadge status={status} t={c.status} />
      </div>
      {!checkin ? (
        <p className="mt-2 text-ink-muted">{c.notStarted}</p>
      ) : (
        <div className="mt-3 space-y-3">
          <dl className="grid gap-x-6 gap-y-1 text-body sm:grid-cols-2">
            <div>
              <dt className="inline text-ink-muted">{c.arrival} </dt>
              <dd className="inline font-semibold" data-testid="checkin-arrival">
                {checkin.arrivalTime ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="inline text-ink-muted">{c.online} </dt>
              <dd className="inline">
                {checkin.onlineFiches}
                {checkin.pendingFiches > 0 && <span className="ms-1 font-semibold text-[#8a4b00]">{fill(c.toCheck, { n: checkin.pendingFiches })}</span>}
              </dd>
            </div>
            {checkin.submittedAt && (
              <div>
                <dt className="inline text-ink-muted">{c.sentOn} </dt>
                <dd className="inline">{checkin.submittedAt}</dd>
              </div>
            )}
            {checkin.validatedAt && (
              <div>
                <dt className="inline text-ink-muted">{c.validatedOn} </dt>
                <dd className="inline">
                  {checkin.validatedAt}
                  {checkin.validatedBy && fill(c.by, { name: checkin.validatedBy })}
                </dd>
              </div>
            )}
          </dl>
          {checkin.signature && (
            <details className="rounded-md border border-line-soft p-3" data-testid="checkin-signature">
              <summary className="cursor-pointer font-semibold">
                {fill(c.signedOn, { date: checkin.signature.signedAt })}
                {!checkin.signature.rulesUnchanged && <span className="ms-2 text-caption font-semibold text-error">{c.changed}</span>}
              </summary>
              <dl className="mt-2 space-y-1 text-caption">
                {checkin.signature.evidence && (
                  <>
                    <div>
                      <dt className="inline text-ink-muted">{c.typedName} </dt>
                      <dd className="inline font-semibold" data-testid="checkin-signer">
                        {checkin.signature.evidence.fullName}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline text-ink-muted">{c.ip} </dt>
                      <dd className="inline">{checkin.signature.evidence.ipRecorded ? c.ipRecorded : c.ipNone}</dd>
                    </div>
                    <div>
                      <dt className="inline text-ink-muted">{c.browser} </dt>
                      <dd className="inline break-all">{checkin.signature.evidence.userAgent || "—"}</dd>
                    </div>
                  </>
                )}
                <div>
                  <dt className="inline text-ink-muted">{c.language} </dt>
                  <dd className="inline">{isGuestLocale(checkin.signature.rulesLocale) ? (locale === "fr" ? LOCALE_INFO[checkin.signature.rulesLocale].frenchName : (new Intl.DisplayNames(STAFF_LOCALE_INFO[locale].intl, { type: "language" }).of(checkin.signature.rulesLocale) ?? checkin.signature.rulesLocale)) : checkin.signature.rulesLocale}</dd>
                </div>
                <div>
                  <dt className="inline text-ink-muted">{c.hash} </dt>
                  <dd className="inline break-all font-mono">{checkin.signature.rulesHash}</dd>
                </div>
              </dl>
              <p className="mt-2 whitespace-pre-line rounded-sm bg-surface-2 p-2 text-caption">{checkin.signature.rulesText || c.noRules}</p>
              <p className="mt-2 text-caption text-ink-muted">{c.legal}</p>
            </details>
          )}
          {checkin.pendingFiches > 0 && (
            <p className="text-caption text-ink-muted">{c.howTo}</p>
          )}
          {canValidate && <ValidateCheckinButton scope={scope} t={t.buttons} />}
        </div>
      )}
    </section>
  );
}
