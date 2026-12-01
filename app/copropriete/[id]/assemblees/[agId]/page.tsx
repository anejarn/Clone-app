import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { card, CoownerFallback, CoownerFrame } from "@/components/coowner/CoownerFrame";
import { ActionForm } from "@/components/quality/ActionForm";
import { coownerDateTime, fill, percentText, type CoownerLocale, type CoownerMessages } from "@/lib/i18n/coowner";
import { coownerAssembly } from "@/lib/server/syndic/assemblies";
import { coownerContext, frameOf } from "@/lib/server/syndic/context";
import type { CoproMajority } from "@/lib/generated/prisma/enums";
import { fieldClass, labelClass } from "@/components/quality/ActionForm";
import { giveProxyAction, revokeProxyAction, voteAction } from "../../../actions";

export const metadata: Metadata = { title: "Assemblée générale" };

/**
 * An assemblée générale for a copropriétaire (V2-5): convocation, documents, agenda; while the vote is open, one form
 * per resolution and lot (for, against, abstention — final once cast); once closed, the results frozen at closing and
 * the procès-verbal. Proxies (pouvoirs): give one for a lot to another copropriétaire, revoke it until the lot has
 * voted, and vote for the lots whose proxy the copropriétaire holds.
 */
export default function Page(props: PageProps<"/copropriete/[id]/assemblees/[agId]">) {
  return (
    <Suspense fallback={<CoownerFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

function majorityText(t: CoownerMessages, locale: CoownerLocale, m: CoproMajority, threshold: number | null, headcount: number | null) {
  return fill(t.assemblies.majority[m], { threshold: threshold ? percentText(threshold, locale) : "", headcount: headcount ? percentText(headcount, locale) : "" });
}

/** « Lot A1 (120 tantièmes) », with « pouvoir de … » for a lot the copropriétaire votes for as a proxy holder. */
function lotLabel(g: CoownerMessages["assemblies"], l: { number: string; weight: number; proxyFrom: string | null }) {
  return l.proxyFrom ? fill(g.heldFrom, { number: l.number, weight: l.weight, name: l.proxyFrom }) : fill(g.lotVote, { number: l.number, weight: l.weight });
}

async function Content({ params }: PageProps<"/copropriete/[id]/assemblees/[agId]">) {
  const { id, agId } = await params;
  const c = await coownerContext(`/copropriete/${id}/assemblees/${agId}`, id);
  const { t, locale } = c;
  const g = t.assemblies;
  const a = await coownerAssembly(c.viewer, id, agId);
  const here = `/copropriete/${id}/assemblees/${agId}`;
  if (!a) {
    return (
      <CoownerFrame {...frameOf(c)} active="assemblies" here={here} title={g.notFound}>
        <Link href={`/copropriete/${id}/assemblees`} className="underline">
          {g.back}
        </Link>
      </CoownerFrame>
    );
  }
  return (
    <CoownerFrame {...frameOf(c)} active="assemblies" here={here} title={a.title} intro={`${g.kind[a.kind]} · ${g.status[a.status]}`}>
      <Link href={`/copropriete/${id}/assemblees`} className="mb-4 inline-block underline">
        {g.back}
      </Link>
      <section className={`${card} mb-6 space-y-1`}>
        <p>
          <strong>{g.when} :</strong> {coownerDateTime(a.scheduledAt, locale)}
        </p>
        {a.place && (
          <p>
            <strong>{g.place} :</strong> <bdi>{a.place}</bdi>
          </p>
        )}
        {a.visioUrl && (
          <p>
            <strong>{g.visio} :</strong>{" "}
            <a href={a.visioUrl} className="break-all underline" rel="noopener noreferrer" target="_blank">
              {a.visioUrl}
            </a>
          </p>
        )}
        {a.voteOpensAt && a.voteClosesAt && <p>{fill(g.window, { from: coownerDateTime(a.voteOpensAt, locale), to: coownerDateTime(a.voteClosesAt, locale) })}</p>}
        <p className="font-semibold" data-testid="coowner-vote-state">
          {a.open ? g.voteOpen : g.voteNotOpen}
        </p>
        <p className="flex flex-wrap gap-4 pt-2">
          <a href={`${here}/convocation`} className="font-semibold underline">
            {g.convocation}
          </a>
          {a.status === "CLOSED" && (
            <a href={`${here}/pv`} className="font-semibold underline" data-testid="coowner-minutes">
              {g.minutes}
            </a>
          )}
        </p>
        {a.files.length > 0 && (
          <div className="pt-2">
            <p className="font-semibold">{g.documents}</p>
            <ul>
              {a.files.map((f) => (
                <li key={f.id}>
                  <a href={`/copropriete/${id}/fichiers/${f.id}`} className="underline" target="_blank" rel="noopener">
                    {f.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      {a.canGive && a.myLots.length > 0 && (
        <section className={`${card} mb-6`} aria-labelledby="proxies" data-testid="coowner-proxies">
          <h2 id="proxies" className="mb-1 font-semibold">
            {g.proxies}
          </h2>
          <p className="mb-3 text-caption text-ink-muted">{fill(g.proxiesIntro, { max: a.maxProxiesPerHolder ?? "" })}</p>
          <ul className="space-y-3">
            {a.myLots.map((l) => (
              <li key={l.lotId} data-testid="coowner-proxy-lot">
                {l.proxy ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <p>
                      {fill(g.proxyLot, { number: l.number })} — {fill(g.proxyTo, { name: l.proxy.holderName })}
                    </p>
                    {l.proxy.revocable ? (
                      <ActionForm action={revokeProxyAction.bind(null, id, agId, l.proxy.id)} submit={g.revokeProxy} confirmText={g.confirmRevoke} variant="link" testId="coowner-revoke-proxy" />
                    ) : (
                      l.voted && <p className="text-caption text-ink-muted">{g.proxyLocked}</p>
                    )}
                  </div>
                ) : l.voted ? (
                  <p className="text-caption text-ink-muted">
                    {fill(g.proxyLot, { number: l.number })} — {g.lotVoted}
                  </p>
                ) : a.holders.length === 0 ? (
                  <p className="text-caption text-ink-muted">
                    {fill(g.proxyLot, { number: l.number })} — {g.noHolders}
                  </p>
                ) : (
                  <ActionForm action={giveProxyAction.bind(null, id, agId, l.lotId)} submit={g.giveProxy} variant="outline" className="flex flex-wrap items-end gap-2" label={fill(g.proxyLot, { number: l.number })} testId="coowner-give-proxy">
                    <div>
                      <label htmlFor={`holder-${l.lotId}`} className={labelClass}>
                        {fill(g.proxyLot, { number: l.number })} — {g.proxyHolder}
                      </label>
                      <select id={`holder-${l.lotId}`} name="holderId" required className={fieldClass}>
                        {a.holders.map((h) => (
                          <option key={h.id} value={h.id}>
                            {h.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <h2 className="mb-1 text-title-s font-semibold">{g.agenda}</h2>
      <p className="mb-3 text-caption text-ink-muted">{g.rulesNote}</p>
      <ol className="space-y-4">
        {a.resolutions.map((r) => (
          <li key={r.id} className={card} data-testid="coowner-resolution" data-position={r.position}>
            <h3 className="font-semibold">
              {r.position}. <bdi>{r.title}</bdi>
            </h3>
            {r.description && <p className="mt-1 whitespace-pre-line">{r.description}</p>}
            <p className="mt-1 text-caption text-ink-muted">
              {fill(g.key, { key: r.key.name })} · {majorityText(t, locale, r.majority, r.thresholdBps, r.headcountBps)}
            </p>
            <ul className="mt-3 space-y-3">
              {r.lots.map((l) =>
                l.weight === 0 ? (
                  <li key={l.lotId} className="text-caption text-ink-muted">
                    {fill(g.noWeight, { number: l.number })}
                  </li>
                ) : l.choice ? (
                  <li key={l.lotId} data-testid="coowner-my-vote">
                    {lotLabel(g, l)} — {l.proxyTo ? fill(g.proxyVote, { choice: g.choice[l.choice] }) : l.byOther ? fill(g.otherVote, { choice: g.choice[l.choice] }) : fill(g.yourVote, { choice: g.choice[l.choice] })}
                  </li>
                ) : l.proxyTo ? (
                  <li key={l.lotId} className="text-caption" data-testid="coowner-proxy-given">
                    {fill(g.givenVote, { number: l.number, weight: l.weight, name: l.proxyTo })}
                  </li>
                ) : a.open ? (
                  <li key={l.lotId}>
                    <ActionForm action={voteAction.bind(null, id, r.id, l.lotId)} submit={g.vote} confirmText={g.confirmVote} className="space-y-2" label={lotLabel(g, l)} testId={l.proxyFrom ? "coowner-proxy-vote-form" : "coowner-vote-form"}>
                      <fieldset>
                        <legend className="mb-1 font-medium">{lotLabel(g, l)}</legend>
                        <div className="flex flex-wrap gap-4">
                          {(["FOR", "AGAINST", "ABSTAIN"] as const).map((ch) => (
                            <label key={ch} className="inline-flex min-h-10 items-center gap-2">
                              <input type="radio" name="choice" value={ch} required className="size-5" />
                              {g.choice[ch]}
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    </ActionForm>
                  </li>
                ) : (
                  <li key={l.lotId} className="text-caption">
                    {lotLabel(g, l)} — {g.notVoted}
                  </li>
                ),
              )}
            </ul>
            {r.result && (
              <div className="mt-3 rounded-sm bg-surface-2 p-3" data-testid="coowner-result">
                <p className="font-semibold">
                  {g.result} : {r.result.adopted ? g.adopted : r.result.reason === "NO_QUORUM" ? g.noQuorum : g.rejected}
                </p>
                <p className="text-caption">{fill(g.tally, { for: r.result.forWeight, against: r.result.againstWeight, abstain: r.result.abstainWeight, total: r.result.totalWeight })}</p>
              </div>
            )}
          </li>
        ))}
      </ol>
    </CoownerFrame>
  );
}
