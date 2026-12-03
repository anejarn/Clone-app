import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffDate, staffMad, staffMessages, staffNumber } from "@/lib/i18n/staff";
import { staffComputedText } from "@/lib/i18n/staff/computed";
import { ID_RE } from "@/lib/ids";
import { bpsToPercent } from "@/lib/money";
import { MANDATE_TYPES } from "@/lib/quality/mandate";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { homeCompliance } from "@/lib/server/quality/compliance";
import { listRooms } from "@/lib/server/quality/inspections";
import { EQUIPMENTS, listPlans } from "@/lib/server/quality/maintenance";
import { openMandate } from "@/lib/server/quality/mandates";
import { ownerSettings } from "@/lib/server/quality/owner-settings";
import { homeQuality } from "@/lib/server/quality/score";
import { qualitySettings } from "@/lib/server/quality/settings";
import { listStock, STOCK_CATEGORIES } from "@/lib/server/quality/stocks";
import { addPlanAction, addRoomAction, addStockItemAction, cancelTerminationAction, deletePlanAction, deleteRoomAction, deleteStockItemAction, saveMandateAction, updatePlanAction, updateRoomAction } from "../actions";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Fiche qualité");


/** A home's quality sheet (Lot 11, associés): mandate, compliance, score, rooms and reference photos, maintenance, stocks. */
export default function Page({ params }: PageProps<"/admin/qualite/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { organizationId, user } = await requireAdminPage("/admin/qualite");
  const locale = user.locale ?? "fr";
  const st = staffMessages(locale);
  const q = st.quality;
  const x = q.sheet;
  const L = st.qualityLabels;
  const day = (iso: string) => staffDate(new Date(`${iso}T00:00:00Z`), locale);
  const formatMad = (c: number) => staffMad(c, locale);
  const pct = (bps: number) => staffNumber(`${bpsToPercent(bps)} %`, locale);
  const { id } = await params;
  if (!ID_RE.test(id)) notFound();
  const listing = await db.listing.findFirst({ where: { id, organizationId, category: "HOME" }, select: { id: true, title: true, managementType: true, commissionBps: true, ownerId: true, owner: { select: { name: true } } } });
  if (!listing) notFound();
  const [mandate, settings, rooms, plans, stock, quality, compliance, owner] = await Promise.all([
    openMandate(organizationId, id),
    qualitySettings(organizationId),
    listRooms(organizationId, id),
    listPlans(organizationId, { listingId: id }),
    listStock(organizationId, { listingId: id }),
    homeQuality(organizationId, id),
    homeCompliance(organizationId, id),
    ownerSettings(organizationId, listing.ownerId),
  ]);
  return (
    <AdminPage title={listing.title} intro={fill(x.intro, { owner: listing.owner.name })} locale={locale}>
      <Link href="/admin/qualite" className="mb-4 inline-block font-medium underline underline-offset-2">
        {x.back}
      </Link>
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="mandate" className="space-y-3 rounded-lg border border-line bg-white p-4 md:p-6" data-testid="mandate-section">
          <h2 id="mandate" className="text-title-s font-semibold">
            {x.mandate}
          </h2>
          {listing.managementType === "SUBLEASE" ? (
            <p className="text-ink-muted">{x.sublease}</p>
          ) : (
            <>
              {mandate ? (
                <p>
                  {fill(x.mandateLine, { type: q.mandateType[mandate.type], date: day(mandate.startsOn), rate: pct(listing.commissionBps), days: mandate.noticeDays })}
                  {mandate.intro && <span data-testid="mandate-intro">{fill(x.introLine, { rate: pct(mandate.intro.commissionBps), date: day(mandate.intro.endsOn), normal: pct(listing.commissionBps) })}</span>}
                  <strong>{L.mandateStatus[mandate.status]}</strong>
                  {mandate.terminationEffectiveOn && fill(x.endsOn, { date: day(mandate.terminationEffectiveOn), keeps: mandate.ownerKeepsListing ? x.keeps : "" })}
                </p>
              ) : (
                <p className="text-ink-muted">{x.noMandate}</p>
              )}
              {mandate?.status === "TERMINATION_REQUESTED" ? (
                <ActionForm action={cancelTerminationAction.bind(null, mandate.id)} submit={x.cancelTermination} variant="outline" confirmText={x.confirmCancel} />
              ) : (
                <ActionForm action={saveMandateAction.bind(null, listing.id)} submit={mandate ? x.saveMandate : x.createMandate} label={x.mandateLabel}>
                  <div>
                    <label htmlFor="m-type" className={labelClass}>
                      {x.type}
                    </label>
                    <select id="m-type" name="type" defaultValue={mandate?.type ?? "FULL_MANAGEMENT"} className={fieldClass}>
                      {MANDATE_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {fill(x.typeDefault, { type: q.mandateType[t], rate: pct(t === "REMOTE_MANAGEMENT" ? settings.remoteCommissionBps : settings.defaultCommissionBps) })}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="m-commission" className={labelClass}>
                      {x.commission}
                    </label>
                    <input id="m-commission" name="commission" defaultValue={mandate ? bpsToPercent(listing.commissionBps) : ""} className={fieldClass} inputMode="decimal" />
                  </div>
                  <div>
                    <label htmlFor="m-intro" className={labelClass}>
                      {x.introRate}
                    </label>
                    <input id="m-intro" name="introCommission" defaultValue={mandate?.intro ? bpsToPercent(mandate.intro.commissionBps) : ""} className={fieldClass} inputMode="decimal" />
                  </div>
                  <div>
                    <label htmlFor="m-intro-end" className={labelClass}>
                      {x.introEnds}
                    </label>
                    <input id="m-intro-end" name="introEndsOn" type="date" defaultValue={mandate?.intro?.endsOn ?? ""} className={fieldClass} aria-describedby="m-intro-help" />
                    <p id="m-intro-help" className="mt-1 text-caption text-ink-muted">
                      {settings.financeAllocation === "CHECKOUT" ? x.introHelpCheckout : x.introHelpNights} {x.introHelpKept}
                    </p>
                  </div>
                  <div>
                    <label htmlFor="m-start" className={labelClass}>
                      {x.start}
                    </label>
                    <input id="m-start" name="startsOn" type="date" defaultValue={mandate?.startsOn ?? ""} className={fieldClass} />
                  </div>
                  <label className="flex items-start gap-2">
                    <input type="checkbox" name="ownerNameListing" defaultChecked={mandate?.ownerNameListing ?? false} className="mt-1" />
                    <span>{x.ownerListing}</span>
                  </label>
                </ActionForm>
              )}
            </>
          )}
          <p className="text-caption text-ink-muted">
            {fill(x.owner, { residency: L.residency[owner.residency] })}
            {owner.residenceCountry && ` (${owner.residenceCountry})`}
            {fill(x.approval, {
              rule:
                owner.expenseApprovalThresholdCents !== null
                  ? fill(x.above, { amount: formatMad(owner.expenseApprovalThresholdCents) })
                  : settings.expenseApprovalDefaultCents !== null
                    ? fill(x.aboveDefault, { amount: formatMad(settings.expenseApprovalDefaultCents) })
                    : x.notAsked,
            })}
            {owner.bankAccountLast4 && fill(x.account, { last4: owner.bankAccountLast4 })}
          </p>
        </section>

        <section aria-labelledby="compliance" className="space-y-3 rounded-lg border border-line bg-white p-4 md:p-6" data-testid="compliance-section">
          <h2 id="compliance" className="text-title-s font-semibold">
            {x.compliance}
            {compliance?.compliant ? x.compliant : x.toFix}
          </h2>
          <ul className="space-y-1">
            {compliance?.checks.map((c) => (
              <li key={c.key}>
                <strong>{q.check[c.key]}</strong> — {q.checkStatus[c.status]} : {staffComputedText(c.detail, locale)}
              </li>
            ))}
          </ul>
          <a href={`/api/compliance-certificates/${listing.id}`} className="inline-flex h-10 items-center rounded-sm border border-ink px-3 font-semibold hover:bg-surface-2">
            {x.certificate}
          </a>
          <h3 className="pt-2 font-semibold">{fill(x.score, { score: quality.score ?? "–" })}</h3>
          <p className="text-caption text-ink-muted">
            {fill(x.counts, {
              reviews: quality.components.counts.reviews,
              tickets: quality.components.counts.tickets,
              late: quality.components.counts.lateCleanings,
              cleanings: quality.components.counts.cleanings,
              rooms: quality.components.counts.inspectedRooms,
            })}
          </p>
        </section>
      </div>

      <section aria-labelledby="rooms" className="mt-8 space-y-3">
        <h2 id="rooms" className="text-title-s font-semibold">
          {x.rooms}
        </h2>
        <ul className="grid gap-4 md:grid-cols-2" data-testid="rooms">
          {rooms.map((r) => (
            <li key={r.id} className="space-y-2 rounded-lg border border-line bg-white p-4">
              <h3 className="font-semibold">{r.name}</h3>
              {r.referenceUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.referenceUrl} alt={fill(x.reference, { name: r.name })} className="aspect-video w-full rounded-sm object-cover" />
              ) : (
                <p className="text-caption text-ink-muted">{x.noReference}</p>
              )}
              <ActionForm action={updateRoomAction.bind(null, r.id)} submit={x.saveRoom} label={fill(x.roomLabel, { name: r.name })}>
                <input name="name" defaultValue={r.name} aria-label={x.roomName} className={fieldClass} required maxLength={80} />
                <input name="instructions" defaultValue={r.instructions} aria-label={x.toCheck} placeholder={x.toCheckPlaceholder} className={fieldClass} maxLength={500} />
                <label className="block text-micro font-medium">
                  {x.referencePhoto}
                  <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" className="mt-1 block w-full text-body" />
                </label>
              </ActionForm>
              <ActionForm action={deleteRoomAction.bind(null, r.id)} submit={x.deleteRoom} variant="link" confirmText={fill(x.confirmDeleteRoom, { name: r.name })} />
            </li>
          ))}
        </ul>
        <ActionForm action={addRoomAction.bind(null, listing.id)} submit={x.addRoom} label={x.addRoomLabel} className="flex flex-wrap items-end gap-3">
          <input name="name" aria-label={x.newRoom} placeholder={x.newRoomPlaceholder} className={`${fieldClass} max-w-xs`} required maxLength={80} />
          <input name="instructions" aria-label={x.toCheck} placeholder={x.toCheck} className={`${fieldClass} max-w-sm`} maxLength={500} />
        </ActionForm>
      </section>

      <section aria-labelledby="plans" className="mt-8 space-y-3">
        <h2 id="plans" className="text-title-s font-semibold">
          {x.plans}
        </h2>
        <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="plans">
          {plans.map((p) => (
            <li key={p.id} className="space-y-2 p-3">
              <p>
                <strong>{p.label}</strong>
                {fill(x.planLine, { equipment: L.equipment[p.equipment], days: p.intervalDays, date: day(p.nextDueOn) })}
                {p.lastDoneOn && fill(x.lastDone, { date: day(p.lastDoneOn) })}
                {p.openTaskId && x.taskOpen}
                {!p.active && x.paused}
              </p>
              <div className="flex flex-wrap gap-3">
                <ActionForm action={updatePlanAction.bind(null, p.id)} submit={p.active ? x.pause : x.resume} variant="outline" className="space-y-2">
                  <input type="hidden" name="equipment" value={p.equipment} />
                  <input type="hidden" name="label" value={p.label} />
                  <input type="hidden" name="intervalDays" value={p.intervalDays} />
                  <input type="hidden" name="leadDays" value={p.leadDays} />
                  <input type="hidden" name="nextDueOn" value={p.nextDueOn} />
                  <input type="hidden" name="notes" value={p.notes} />
                  <input type="hidden" name="active" value={p.active ? "off" : "on"} />
                </ActionForm>
                <ActionForm action={deletePlanAction.bind(null, p.id)} submit={x.delete} variant="link" confirmText={fill(x.confirmDeletePlan, { label: p.label })} />
              </div>
            </li>
          ))}
        </ul>
        <ActionForm action={addPlanAction.bind(null, listing.id)} submit={x.addPlan} label={x.addPlanLabel} className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
          <select name="equipment" aria-label={x.equipment} className={fieldClass} defaultValue="AIR_CONDITIONING">
            {EQUIPMENTS.map((e) => (
              <option key={e} value={e}>
                {L.equipment[e]}
              </option>
            ))}
          </select>
          <input name="label" aria-label={x.planTitle} placeholder={x.planTitlePlaceholder} className={fieldClass} required minLength={2} maxLength={120} />
          <input name="intervalDays" aria-label={x.every} placeholder={x.everyPlaceholder} className={fieldClass} inputMode="numeric" required />
          <input name="leadDays" aria-label={x.lead} placeholder={x.leadPlaceholder} className={fieldClass} inputMode="numeric" />
          <input name="nextDueOn" aria-label={x.next} type="date" className={fieldClass} required />
          <input name="notes" aria-label={x.notes} placeholder={x.notesPlaceholder} className={fieldClass} maxLength={1000} />
        </ActionForm>
      </section>

      <section aria-labelledby="stock" className="mt-8 space-y-3">
        <h2 id="stock" className="text-title-s font-semibold">
          {x.stock}
        </h2>
        <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="stock-items">
          {stock.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <span>
                <strong>{i.name}</strong>
                {fill(x.stockLine, { category: L.stockCategory[i.category], quantity: i.quantity, unit: i.unit, min: i.minQuantity })}
                {i.low && <strong className="text-error">{x.low}</strong>}
              </span>
              <ActionForm action={deleteStockItemAction.bind(null, i.id)} submit={x.delete} variant="link" confirmText={fill(x.confirmDeleteItem, { name: i.name })} />
            </li>
          ))}
        </ul>
        <ActionForm action={addStockItemAction.bind(null, listing.id)} submit={x.addItem} label={x.addItemLabel} className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
          <input name="name" aria-label={x.item} placeholder={x.itemPlaceholder} className={fieldClass} required maxLength={80} />
          <select name="category" aria-label={x.category} className={fieldClass} defaultValue="LINEN">
            {STOCK_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {L.stockCategory[c]}
              </option>
            ))}
          </select>
          <input name="unit" aria-label={x.unit} placeholder={x.unitPlaceholder} className={fieldClass} maxLength={30} />
          <input name="quantity" aria-label={x.quantity} placeholder={x.quantity} className={fieldClass} inputMode="numeric" />
          <input name="minQuantity" aria-label={x.min} placeholder={x.min} className={fieldClass} inputMode="numeric" />
        </ActionForm>
      </section>
    </AdminPage>
  );
}
