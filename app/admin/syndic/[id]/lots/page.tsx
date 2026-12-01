import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { box, SyndicTabs, tableClass, td, th } from "@/components/admin/syndic/SyndicTabs";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffDate, staffNumber } from "@/lib/i18n/staff";
import { coproStructure, LOT_TYPES } from "@/lib/server/syndic/setup";
import { requireAdminPage } from "@/lib/server/authz";
import { staffCopro } from "@/lib/server/syndic/staff-context";
import { staffTitle } from "@/lib/server/staff-metadata";
import { bpsText } from "@/lib/syndic/votes";
import { todayIso } from "@/lib/server/syndic/common";
import { addBuildingAction, deleteLotAction, recordSaleAction, saveKeyAction, saveLotAction, setOwnershipAction, setTantiemesAction } from "../../actions";

export const generateMetadata = staffTitle("Copropriété");

/**
 * Structure of a copropriété (V2-5): buildings, keys of tantièmes (each checked against its declared total), lots with
 * their owners and shares. A key is used by calls and votes only once complete; a lot is called only once its owners'
 * shares make 100 %.
 */
export default function Page(props: PageProps<"/admin/syndic/[id]/lots">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/syndic/[id]/lots">) {
  const { id } = await params;
  const { access, locale, t, copro } = await staffCopro(await requireAdminPage("/admin/syndic"), id);
  const s = await coproStructure(access.organizationId, id);
  const l = t.lots;
  const today = todayIso();
  const day = (iso: string) => staffDate(new Date(`${iso}T00:00:00Z`), locale);
  return (
    <AdminPage title={copro.name} locale={locale}>
      <SyndicTabs coproId={id} active="lots" t={t} />
      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <section className={box} aria-labelledby="buildings">
          <h2 id="buildings" className="mb-2 font-semibold">
            {l.buildings}
          </h2>
          {s.buildings.length === 0 ? <p className="mb-3 text-ink-muted">{l.noBuilding}</p> : <p className="mb-3">{s.buildings.map((b) => b.name).join(" · ")}</p>}
          <ActionForm action={addBuildingAction.bind(null, id)} submit={l.addBuilding} variant="outline" className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="b-name" className={labelClass}>
                {l.buildingName}
              </label>
              <input id="b-name" name="name" required maxLength={80} className={fieldClass} />
            </div>
          </ActionForm>
        </section>
        <section className={box} aria-labelledby="keys">
          <h2 id="keys" className="mb-2 font-semibold">
            {l.keys}
          </h2>
          <ul className="mb-3 space-y-1" data-testid="syndic-keys">
            {s.keys.map((k) => (
              <li key={k.id} data-ok={k.ok}>
                <strong>{k.name}</strong> · {l.keyKind[k.kind]}
                {k.buildingName && <> · {k.buildingName}</>} · <span className={k.ok ? "" : "font-semibold text-error"}>{k.ok ? fill(l.keyOk, { sum: k.sum, total: k.totalTantiemes }) : fill(l.keyBad, { sum: k.sum, total: k.totalTantiemes, diff: k.diff > 0 ? `+${k.diff}` : k.diff })}</span>
              </li>
            ))}
          </ul>
          <details>
            <summary className="cursor-pointer text-caption font-semibold">{l.addKey}</summary>
            <ActionForm action={saveKeyAction.bind(null, id, null)} submit={l.addKey} variant="outline" className="mt-2 grid gap-2 sm:grid-cols-3">
              <div>
                <label htmlFor="k-name" className={labelClass}>
                  {l.keyName}
                </label>
                <input id="k-name" name="name" required maxLength={80} className={fieldClass} />
              </div>
              <div>
                <label htmlFor="k-total" className={labelClass}>
                  {l.keyTotal}
                </label>
                <input id="k-total" name="total" inputMode="numeric" defaultValue="1000" className={fieldClass} />
              </div>
              <div>
                <label htmlFor="k-building" className={labelClass}>
                  {l.keyBuilding}
                </label>
                <select id="k-building" name="buildingId" className={fieldClass} defaultValue="">
                  <option value="">{l.allBuildings}</option>
                  {s.buildings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            </ActionForm>
          </details>
        </section>
      </div>

      {s.keys.map((k) => (
        <details key={k.id} className={`${box} mb-4`}>
          <summary className="cursor-pointer font-semibold">{fill(l.tantiemes, { name: k.name })}</summary>
          <p className="mt-2 text-caption text-ink-muted">{fill(l.tantiemesHelp, { total: k.totalTantiemes })}</p>
          <ActionForm action={setTantiemesAction.bind(null, id, k.id)} submit={l.saveTantiemes} className="mt-3 space-y-3" testId={`syndic-tantiemes-${k.kind === "GENERAL" ? "general" : k.id}`}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {s.lots
                .filter((lot) => !k.buildingId || lot.buildingId === k.buildingId || lot.tantiemes[k.id])
                .map((lot) => (
                  <div key={lot.id}>
                    <label htmlFor={`t-${k.id}-${lot.id}`} className={labelClass}>
                      {lot.number}
                    </label>
                    <input id={`t-${k.id}-${lot.id}`} name={`lot_${lot.id}`} inputMode="numeric" defaultValue={lot.tantiemes[k.id] ?? ""} className={fieldClass} />
                  </div>
                ))}
            </div>
          </ActionForm>
          <ActionForm action={saveKeyAction.bind(null, id, k.id)} submit={l.saveKey} variant="outline" className="mt-4 flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor={`kn-${k.id}`} className={labelClass}>
                {l.keyName}
              </label>
              <input id={`kn-${k.id}`} name="name" defaultValue={k.name} className={fieldClass} />
            </div>
            <div>
              <label htmlFor={`kt-${k.id}`} className={labelClass}>
                {l.keyTotal}
              </label>
              <input id={`kt-${k.id}`} name="total" defaultValue={k.totalTantiemes} inputMode="numeric" className={fieldClass} />
            </div>
            <input type="hidden" name="buildingId" value={k.buildingId ?? ""} />
          </ActionForm>
        </details>
      ))}

      <section aria-labelledby="lots-title" className="mt-6">
        <h2 id="lots-title" className="mb-3 text-title-s font-semibold">
          {l.title}
        </h2>
        {s.lots.length === 0 ? (
          <p className={`${box} mb-4`}>{l.none}</p>
        ) : (
          <div className="mb-4 overflow-x-auto rounded-lg border border-line bg-white">
            <table className={`${tableClass} min-w-[760px]`} data-testid="syndic-lots">
              <thead>
                <tr className="border-b border-line">
                  <th className={th}>{l.number}</th>
                  <th className={th}>{l.building}</th>
                  <th className={th}>{l.type}</th>
                  <th className={th}>{l.floor}</th>
                  <th className={th}>{l.surface}</th>
                  {s.keys.map((k) => (
                    <th key={k.id} className={th}>
                      {k.name}
                    </th>
                  ))}
                  <th className={th}>{l.owners}</th>
                </tr>
              </thead>
              <tbody>
                {s.lots.map((lot) => (
                  <tr key={lot.id} className="border-b border-line-soft" data-testid="syndic-lot-row">
                    <td className={`${td} font-semibold`}>{lot.number}</td>
                    <td className={td}>{lot.buildingName ?? l.nobody}</td>
                    <td className={td}>{t.lotType[lot.type]}</td>
                    <td className={td}>{lot.floor ?? l.nobody}</td>
                    <td className={td}>{lot.surfaceM2 ?? l.nobody}</td>
                    {s.keys.map((k) => (
                      <td key={k.id} className={td}>
                        {lot.tantiemes[k.id] ?? 0}
                      </td>
                    ))}
                    <td className={td}>
                      {lot.owners.length === 0 ? (
                        <span className="text-error">{l.noOwners}</span>
                      ) : (
                        lot.owners.map((o) => (
                          <span key={o.ownerId} className="block">
                            {o.name}
                            {lot.owners.length > 1 && ` (${staffNumber(bpsText(o.shareBps), locale)})`}
                          </span>
                        ))
                      )}
                      {lot.since && <span className="block text-micro text-ink-muted">{fill(l.since, { date: day(lot.since) })}</span>}
                      {!lot.sharesOk && lot.owners.length > 0 && <span className="block text-error">{l.sharesBad}</span>}
                      {lot.history.length > 0 && (
                        <details className="mt-1" data-testid="syndic-lot-history">
                          <summary className="cursor-pointer underline">{l.history}</summary>
                          <ul className="text-micro text-ink-muted">
                            {lot.history.map((h, i) => (
                              <li key={i}>{fill(l.historyRow, { name: h.name, share: staffNumber(bpsText(h.shareBps), locale), from: h.start ? day(h.start) : l.origin, to: day(h.end) })}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                      <details className="mt-1">
                        <summary className="cursor-pointer underline">{l.edit}</summary>
                        <ActionForm action={setOwnershipAction.bind(null, id, lot.id)} submit={l.saveOwners} variant="outline" className="mt-2 space-y-2" label={fill(l.ownersOf, { number: lot.number })}>
                          <p className="text-micro text-ink-muted">{l.ownersHelp}</p>
                          {[0, 1, 2].map((i) => (
                            <div key={i} className="flex gap-2">
                              <select name={`owner_${i}`} aria-label={`${l.owner} ${i + 1}`} defaultValue={lot.owners[i]?.ownerId ?? ""} className={`${fieldClass} min-w-40`}>
                                <option value="">{l.nobody}</option>
                                {s.owners.map((o) => (
                                  <option key={o.id} value={o.id}>
                                    {o.name}
                                  </option>
                                ))}
                              </select>
                              <input name={`share_${i}`} aria-label={`${l.share} ${i + 1}`} defaultValue={lot.owners[i] ? String(lot.owners[i].shareBps / 100).replace(".", ",") : ""} className={`${fieldClass} w-24`} />
                            </div>
                          ))}
                        </ActionForm>
                        <ActionForm action={recordSaleAction.bind(null, id, lot.id)} submit={l.recordSale} variant="outline" className="mt-3 space-y-2 rounded-sm border border-line p-2" label={fill(l.saleOf, { number: lot.number })} testId="syndic-sale">
                          <p className="font-medium">{l.sale}</p>
                          <p className="text-micro text-ink-muted">
                            {l.saleHelp} {t.legal}
                          </p>
                          <div>
                            <label htmlFor={`sale-date-${lot.id}`} className={labelClass}>
                              {l.saleDate}
                            </label>
                            <input id={`sale-date-${lot.id}`} name="date" type="date" required max={today} defaultValue={today} className={`${fieldClass} w-44`} />
                          </div>
                          {[0, 1, 2].map((i) => (
                            <div key={i} className="flex gap-2">
                              <select name={`owner_${i}`} aria-label={`${l.buyer} ${i + 1}`} defaultValue="" className={`${fieldClass} min-w-40`}>
                                <option value="">{l.nobody}</option>
                                {s.owners.map((o) => (
                                  <option key={o.id} value={o.id}>
                                    {o.name}
                                  </option>
                                ))}
                              </select>
                              <input name={`share_${i}`} aria-label={`${l.share} ${i + 1}`} defaultValue="" className={`${fieldClass} w-24`} />
                            </div>
                          ))}
                        </ActionForm>
                        <ActionForm action={saveLotAction.bind(null, id, lot.id)} submit={l.saveLot} variant="outline" className="mt-3 grid gap-2">
                          <LotFields l={l} types={t.lotType} buildings={s.buildings} lot={lot} prefix={lot.id} />
                        </ActionForm>
                        <ActionForm action={deleteLotAction.bind(null, id, lot.id)} submit={l.delete} variant="link" confirmText={l.confirmDelete} className="mt-2" />
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <details className={box}>
          <summary className="cursor-pointer font-semibold">{l.addLot}</summary>
          <ActionForm action={saveLotAction.bind(null, id, null)} submit={l.addLot} className="mt-3 grid gap-2 sm:grid-cols-3" testId="syndic-add-lot">
            <LotFields l={l} types={t.lotType} buildings={s.buildings} lot={null} prefix="new" />
          </ActionForm>
        </details>
      </section>
    </AdminPage>
  );
}

type LotTexts = Awaited<ReturnType<typeof staffCopro>>["t"]["lots"];

function LotFields({ l, types, buildings, lot, prefix }: { l: LotTexts; types: Record<(typeof LOT_TYPES)[number], string>; buildings: { id: string; name: string }[]; lot: { number: string; type: string; floor: number | null; surfaceM2: number | null; buildingId: string | null } | null; prefix: string }) {
  return (
    <>
      <div>
        <label htmlFor={`${prefix}-number`} className={labelClass}>
          {l.number}
        </label>
        <input id={`${prefix}-number`} name="number" required maxLength={40} defaultValue={lot?.number} className={fieldClass} />
      </div>
      <div>
        <label htmlFor={`${prefix}-type`} className={labelClass}>
          {l.type}
        </label>
        <select id={`${prefix}-type`} name="type" defaultValue={lot?.type ?? "APARTMENT"} className={fieldClass}>
          {LOT_TYPES.map((x) => (
            <option key={x} value={x}>
              {types[x]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${prefix}-building`} className={labelClass}>
          {l.building}
        </label>
        <select id={`${prefix}-building`} name="buildingId" defaultValue={lot?.buildingId ?? ""} className={fieldClass}>
          <option value="">{l.nobody}</option>
          {buildings.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${prefix}-floor`} className={labelClass}>
          {l.floor}
        </label>
        <input id={`${prefix}-floor`} name="floor" inputMode="numeric" defaultValue={lot?.floor ?? ""} className={fieldClass} />
      </div>
      <div>
        <label htmlFor={`${prefix}-surface`} className={labelClass}>
          {l.surface}
        </label>
        <input id={`${prefix}-surface`} name="surface" inputMode="decimal" defaultValue={lot?.surfaceM2 ?? ""} className={fieldClass} />
      </div>
    </>
  );
}
