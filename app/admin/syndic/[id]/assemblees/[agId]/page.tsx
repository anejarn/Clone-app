import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { box, SyndicTabs } from "@/components/admin/syndic/SyndicTabs";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffDateTime, staffNumber, type StaffLocale, type StaffMessages } from "@/lib/i18n/staff";
import type { CoproMajority } from "@/lib/generated/prisma/enums";
import { MAJORITIES, staffAssembly, VOTE_CHOICES } from "@/lib/server/syndic/assemblies";
import { coproStructure } from "@/lib/server/syndic/setup";
import { requireAdminPage } from "@/lib/server/authz";
import { staffCopro } from "@/lib/server/syndic/staff-context";
import { staffTitle } from "@/lib/server/staff-metadata";
import { bpsText, type TallyResult } from "@/lib/syndic/votes";
import { addDocumentAction, addProxyAction, addResolutionAction, cancelAssemblyAction, closeAssemblyAction, conveneAction, deleteResolutionAction, proxyVoteAction, revokeProxyAction, setQuorumAction } from "../../../actions";

export const generateMetadata = staffTitle("Assemblée générale");

/**
 * An assemblée générale (V2-5): agenda (resolutions with key and majority), documents, quorum; convening (vote window,
 * convocations by e-mail with the PDF); proxies (pouvoirs: recorded, revoked, a named holder's votes typed here);
 * participation while open; closing (results computed and frozen) and the PV.
 */
export default function Page(props: PageProps<"/admin/syndic/[id]/assemblees/[agId]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

function rule(t: StaffMessages["syndic"], locale: StaffLocale, m: CoproMajority, threshold: number | null, headcount: number | null) {
  const th = threshold ? fill(t.ag.thresholdOf, { value: staffNumber(bpsText(threshold), locale) }) : "";
  const hc = headcount ? fill(t.ag.headcountOf, { value: staffNumber(bpsText(headcount), locale) }) : "";
  return fill(t.ag.rule, { majority: t.majority[m], threshold: th + hc });
}

function resultText(t: StaffMessages["syndic"], r: TallyResult) {
  return fill(t.ag.result, { result: r.adopted ? t.ag.adopted : r.reason === "NO_QUORUM" ? t.ag.noQuorum : r.reason === "HEADCOUNT_NOT_REACHED" ? t.ag.headcountFail : t.ag.rejected });
}

const inputLocal = (d: Date) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Casablanca", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};

async function Content({ params }: PageProps<"/admin/syndic/[id]/assemblees/[agId]">) {
  const { id, agId } = await params;
  const { access, locale, t, copro } = await staffCopro(await requireAdminPage("/admin/syndic"), id);
  const [a, s] = await Promise.all([staffAssembly(access.organizationId, id, agId), coproStructure(access.organizationId, id)]);
  if (!a) notFound();
  const g = t.ag;
  const draft = a.status === "DRAFT";
  const open = a.status === "DRAFT" || a.status === "CONVENED";
  const base = `/admin/syndic/${id}/assemblees/${agId}`;
  return (
    <AdminPage title={a.title} intro={`${t.assemblyKind[a.kind]} · ${staffDateTime(a.scheduledAt, locale)} · ${t.assemblyStatus[a.status]}`} locale={locale}>
      <SyndicTabs coproId={id} active="assemblies" t={t} />
      <Link href={`/admin/syndic/${id}/assemblees`} className="mb-3 inline-block underline">
        {g.back}
      </Link>
      <section className={`${box} mb-6 space-y-1`}>
        {a.place && <p>{a.place}</p>}
        {a.visioUrl && <p className="break-all">{a.visioUrl}</p>}
        <p>
          {g.quorum} : <strong>{staffNumber(bpsText(a.quorumBps), locale)}</strong>
        </p>
        {a.voteOpensAt && a.voteClosesAt && <p>{fill(g.window, { from: staffDateTime(a.voteOpensAt, locale), to: staffDateTime(a.voteClosesAt, locale) })}</p>}
        <p className="flex flex-wrap gap-4 pt-2">
          <a href={`${base}/convocation`} className="font-semibold underline" target="_blank" rel="noopener">
            {g.convocationPdf}
          </a>
          {a.status === "CLOSED" && (
            <a href={`${base}/pv`} className="font-semibold underline" target="_blank" rel="noopener" data-testid="syndic-minutes">
              {g.minutesPdf}
            </a>
          )}
        </p>
        {draft && (
          <ActionForm action={setQuorumAction.bind(null, id, agId)} submit={g.saveQuorum} variant="outline" className="flex flex-wrap items-end gap-2 pt-2">
            <div>
              <label htmlFor="quorum" className={labelClass}>
                {g.quorum}
              </label>
              <input id="quorum" name="quorum" defaultValue={String(a.quorumBps / 100).replace(".", ",")} className={`${fieldClass} w-28`} />
              <p className="mt-1 text-micro text-ink-muted">{t.legal}</p>
            </div>
          </ActionForm>
        )}
      </section>

      <h2 className="mb-3 text-title-s font-semibold">{g.resolutions}</h2>
      {a.resolutions.length === 0 ? (
        <p className={`${box} mb-4`}>{g.noResolutions}</p>
      ) : (
        <ol className="mb-4 space-y-3" data-testid="syndic-resolutions">
          {a.resolutions.map((r) => (
            <li key={r.id} className={box} data-testid="syndic-resolution" data-position={r.position}>
              <p className="font-semibold">
                {r.position}. {r.title}
              </p>
              {r.description && <p className="whitespace-pre-line">{r.description}</p>}
              <p className="text-caption text-ink-muted">
                {r.key.name} · {rule(t, locale, r.majority, r.thresholdBps, r.headcountBps)}
              </p>
              {r.live && (
                <p className="mt-1 text-caption" data-testid="syndic-live">
                  {g.participation} : {fill(g.live, { lots: r.live.lotsVoted, for: r.live.forWeight, against: r.live.againstWeight, abstain: r.live.abstainWeight, total: r.live.totalWeight })}
                  {r.live.proxyLots > 0 && fill(g.liveProxies, { lots: r.live.proxyLots })}
                </p>
              )}
              {r.result && (
                <div className="mt-2 rounded-sm bg-surface-2 p-2" data-testid="syndic-result">
                  <p className="font-semibold">{resultText(t, r.result)}</p>
                  <p className="text-caption">{fill(g.tally, { for: r.result.forWeight, against: r.result.againstWeight, abstain: r.result.abstainWeight, lots: r.result.lotsVoted, total: r.result.totalWeight })}</p>
                </div>
              )}
              {draft && <ActionForm action={deleteResolutionAction.bind(null, id, agId, r.id)} submit={g.deleteResolution} variant="link" className="mt-1" />}
            </li>
          ))}
        </ol>
      )}

      {draft && (
        <ActionForm action={addResolutionAction.bind(null, id, agId)} submit={g.addResolution} className={`${box} mb-6 grid gap-2 sm:grid-cols-2`} testId="syndic-add-resolution">
          <div className="sm:col-span-2">
            <label htmlFor="r-title" className={labelClass}>
              {g.resTitle}
            </label>
            <input id="r-title" name="title" required minLength={3} maxLength={300} className={fieldClass} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="r-text" className={labelClass}>
              {g.resText}
            </label>
            <textarea id="r-text" name="description" rows={3} maxLength={4000} className={`${fieldClass} h-auto py-2`} />
          </div>
          <div>
            <label htmlFor="r-key" className={labelClass}>
              {g.key}
            </label>
            <select id="r-key" name="keyId" className={fieldClass}>
              {s.keys.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="r-majority" className={labelClass}>
              {g.majority}
            </label>
            <select id="r-majority" name="majority" className={fieldClass}>
              {MAJORITIES.map((m) => (
                <option key={m} value={m}>
                  {t.majority[m]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="r-threshold" className={labelClass}>
              {g.threshold}
            </label>
            <input id="r-threshold" name="threshold" className={fieldClass} />
          </div>
          <div>
            <label htmlFor="r-headcount" className={labelClass}>
              {g.headcount}
            </label>
            <input id="r-headcount" name="headcount" className={fieldClass} />
          </div>
          <p className="text-micro text-ink-muted sm:col-span-2">
            {g.thresholdHelp} {t.legal}
          </p>
        </ActionForm>
      )}

      <section className={`${box} mb-6`} aria-labelledby="docs">
        <h2 id="docs" className="mb-2 font-semibold">
          {g.documents}
        </h2>
        {a.files.length === 0 ? (
          <p className="mb-2 text-ink-muted">{g.noDocuments}</p>
        ) : (
          <ul className="mb-2">
            {a.files.map((f) => (
              <li key={f.id}>
                <a href={`/admin/syndic/fichiers/${f.id}`} className="underline" target="_blank" rel="noopener">
                  {f.title}
                </a>
              </li>
            ))}
          </ul>
        )}
        {(a.status === "DRAFT" || a.status === "CONVENED") && (
          <ActionForm action={addDocumentAction.bind(null, id, agId)} submit={g.upload} variant="outline" className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="doc-title" className={labelClass}>
                {g.docTitle}
              </label>
              <input id="doc-title" name="title" required maxLength={160} className={fieldClass} />
            </div>
            <div>
              <label htmlFor="doc-file" className={labelClass}>
                {g.docFile}
              </label>
              <input id="doc-file" name="file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required className="block text-caption" />
            </div>
          </ActionForm>
        )}
      </section>

      <section className={`${box} mb-6`} aria-labelledby="proxies" data-testid="syndic-proxies">
        <h2 id="proxies" className="mb-1 font-semibold">
          {g.proxiesTitle}
        </h2>
        <p className="mb-2 text-micro text-ink-muted">
          {fill(g.proxies, { max: a.maxProxiesPerHolder })} {t.legal}
        </p>
        {a.proxies.length === 0 ? (
          <p className="mb-2 text-ink-muted">{g.noProxies}</p>
        ) : (
          <ul className="mb-3 space-y-3">
            {a.proxies.map((p) => (
              <li key={p.id} data-testid="syndic-proxy">
                <p>
                  {fill(g.proxyRow, { lot: p.lotNumber, giver: p.giverName, holder: p.holderName })}
                  {p.external && ` (${g.proxyExternal})`} · {fill(g.proxyVotes, { n: p.votes })}
                </p>
                {open && p.votes === 0 && <ActionForm action={revokeProxyAction.bind(null, id, agId, p.id)} submit={g.revokeProxy} confirmText={g.confirmRevokeProxy} variant="link" testId="syndic-revoke-proxy" />}
                {a.status === "CONVENED" && p.external && a.resolutions.some((r) => !p.votedResolutionIds.includes(r.id)) && (
                  <ActionForm action={proxyVoteAction.bind(null, id, agId, p.id)} submit={g.recordProxyVote} variant="outline" className="mt-1 flex flex-wrap items-end gap-2" testId="syndic-proxy-vote">
                    <div>
                      <label htmlFor={`pv-res-${p.id}`} className={labelClass}>
                        {g.proxyVoteFor}
                      </label>
                      <select id={`pv-res-${p.id}`} name="resolutionId" className={fieldClass}>
                        {a.resolutions
                          .filter((r) => !p.votedResolutionIds.includes(r.id))
                          .map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.position}. {r.title}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor={`pv-choice-${p.id}`} className={labelClass}>
                        {g.proxyChoice}
                      </label>
                      <select id={`pv-choice-${p.id}`} name="choice" className={fieldClass}>
                        {VOTE_CHOICES.map((ch) => (
                          <option key={ch} value={ch}>
                            {t.choice[ch]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        )}
        {open && (
          <ActionForm action={addProxyAction.bind(null, id, agId)} submit={g.addProxy} variant="outline" className="grid gap-2 sm:grid-cols-3" testId="syndic-add-proxy">
            <div>
              <label htmlFor="px-giver" className={labelClass}>
                {g.proxyGiver}
              </label>
              <select id="px-giver" name="giver" required className={fieldClass}>
                {a.lots.flatMap((l) =>
                  l.owners.map((o) => (
                    <option key={`${l.id}:${o.id}`} value={`${l.id}:${o.id}`}>
                      {fill(g.proxyLotOwner, { lot: l.number, owner: o.name })}
                    </option>
                  )),
                )}
              </select>
            </div>
            <div>
              <label htmlFor="px-holder" className={labelClass}>
                {g.proxyHolder}
              </label>
              <select id="px-holder" name="holderId" className={fieldClass}>
                <option value="">{g.proxyHolderNone}</option>
                {a.owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="px-name" className={labelClass}>
                {g.proxyHolderName}
              </label>
              <input id="px-name" name="holderName" maxLength={120} className={fieldClass} />
            </div>
          </ActionForm>
        )}
      </section>

      {draft && (
        <ActionForm action={conveneAction.bind(null, id, agId)} submit={g.convene} className={`${box} mb-6 grid gap-2 sm:grid-cols-2`} testId="syndic-convene">
          <p className="text-caption sm:col-span-2">{fill(g.conveneHelp, { days: copro.noticeDays })}</p>
          <div>
            <label htmlFor="opens" className={labelClass}>
              {g.voteOpens}
            </label>
            <input id="opens" name="opens" type="datetime-local" required defaultValue={inputLocal(new Date())} className={fieldClass} />
          </div>
          <div>
            <label htmlFor="closes" className={labelClass}>
              {g.voteCloses}
            </label>
            <input id="closes" name="closes" type="datetime-local" required defaultValue={inputLocal(a.scheduledAt)} className={fieldClass} />
          </div>
        </ActionForm>
      )}
      {a.status === "CONVENED" && <ActionForm action={closeAssemblyAction.bind(null, id, agId)} submit={g.close} confirmText={g.confirmClose} className="mb-4" testId="syndic-close-assembly" />}
      {(a.status === "DRAFT" || a.status === "CONVENED") && <ActionForm action={cancelAssemblyAction.bind(null, id, agId)} submit={g.cancel} confirmText={g.confirmCancel} variant="link" />}
    </AdminPage>
  );
}
