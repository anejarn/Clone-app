import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { formatDate, formatMad } from "@/lib/format";
import { ID_RE } from "@/lib/ids";
import { bpsToPercent } from "@/lib/money";
import { CHECK_LABEL } from "@/lib/quality/compliance";
import { EQUIPMENT_LABEL, MANDATE_STATUS_LABEL, RESIDENCY_LABEL, STOCK_CATEGORY_LABEL } from "@/lib/quality/labels";
import { MANDATE_TYPE_LABEL, MANDATE_TYPES } from "@/lib/quality/mandate";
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

const day = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`));
const STATUS = { OK: "Conforme", WARNING: "À surveiller", MISSING: "Non conforme" } as const;

/** A home's quality sheet (Lot 11, associés): mandate, compliance, score, rooms and reference photos, maintenance, stocks. */
export default function Page({ params }: PageProps<"/admin/qualite/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { organizationId } = await requireAdminPage("/admin/qualite");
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
    <AdminPage title={listing.title} intro={`Fiche qualité · propriétaire : ${listing.owner.name}`}>
      <Link href="/admin/qualite" className="mb-4 inline-block font-medium underline underline-offset-2">
        Retour à Qualité
      </Link>
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="mandate" className="space-y-3 rounded-lg border border-line bg-white p-4 md:p-6" data-testid="mandate-section">
          <h2 id="mandate" className="text-title-s font-semibold">
            Mandat de gestion
          </h2>
          {listing.managementType === "SUBLEASE" ? (
            <p className="text-ink-muted">Sous-location : pas de mandat (Sigma verse un loyer au propriétaire).</p>
          ) : (
            <>
              {mandate ? (
                <p>
                  {MANDATE_TYPE_LABEL[mandate.type]} depuis le {day(mandate.startsOn)} · commission {bpsToPercent(listing.commissionBps)} % · préavis {mandate.noticeDays} jours · <strong>{MANDATE_STATUS_LABEL[mandate.status]}</strong>
                  {mandate.terminationEffectiveOn && ` (fin le ${day(mandate.terminationEffectiveOn)}${mandate.ownerKeepsListing ? ", le propriétaire garde son annonce et ses avis" : ""})`}
                </p>
              ) : (
                <p className="text-ink-muted">Aucun mandat enregistré.</p>
              )}
              {mandate?.status === "TERMINATION_REQUESTED" ? (
                <ActionForm action={cancelTerminationAction.bind(null, mandate.id)} submit="Annuler la résiliation (à la demande du propriétaire)" variant="outline" confirmText="Annuler la résiliation de ce mandat ?" />
              ) : (
                <ActionForm action={saveMandateAction.bind(null, listing.id)} submit={mandate ? "Enregistrer le mandat" : "Créer le mandat"} label="Mandat">
                  <div>
                    <label htmlFor="m-type" className={labelClass}>
                      Type
                    </label>
                    <select id="m-type" name="type" defaultValue={mandate?.type ?? "FULL_MANAGEMENT"} className={fieldClass}>
                      {MANDATE_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {MANDATE_TYPE_LABEL[t]} (par défaut {bpsToPercent(t === "REMOTE_MANAGEMENT" ? settings.remoteCommissionBps : settings.defaultCommissionBps)} %)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="m-commission" className={labelClass}>
                      Commission (%) — vide : celle du type
                    </label>
                    <input id="m-commission" name="commission" defaultValue={mandate ? bpsToPercent(listing.commissionBps) : ""} className={fieldClass} inputMode="decimal" />
                  </div>
                  <div>
                    <label htmlFor="m-start" className={labelClass}>
                      Début
                    </label>
                    <input id="m-start" name="startsOn" type="date" defaultValue={mandate?.startsOn ?? ""} className={fieldClass} />
                  </div>
                  <label className="flex items-start gap-2">
                    <input type="checkbox" name="ownerNameListing" defaultChecked={mandate?.ownerNameListing ?? false} className="mt-1" />
                    <span>Annonces et encaissements au nom du propriétaire (il garde son compte, son annonce et ses avis s&apos;il part)</span>
                  </label>
                </ActionForm>
              )}
            </>
          )}
          <p className="text-caption text-ink-muted">
            Propriétaire : {RESIDENCY_LABEL[owner.residency]}
            {owner.residenceCountry && ` (${owner.residenceCountry})`} · validation des dépenses {owner.expenseApprovalThresholdCents === null ? "non demandée" : `au-dessus de ${formatMad(owner.expenseApprovalThresholdCents)}`}
            {owner.bankAccountLast4 && ` · compte se terminant par ${owner.bankAccountLast4}`}
          </p>
        </section>

        <section aria-labelledby="compliance" className="space-y-3 rounded-lg border border-line bg-white p-4 md:p-6" data-testid="compliance-section">
          <h2 id="compliance" className="text-title-s font-semibold">
            Conformité {compliance?.compliant ? "· conforme" : "· à régulariser"}
          </h2>
          <ul className="space-y-1">
            {compliance?.checks.map((c) => (
              <li key={c.key}>
                <strong>{CHECK_LABEL[c.key]}</strong> — {STATUS[c.status]} : {c.detail}
              </li>
            ))}
          </ul>
          <a href={`/api/compliance-certificates/${listing.id}`} className="inline-flex h-10 items-center rounded-sm border border-ink px-3 font-semibold hover:bg-surface-2">
            Certificat de conformité (PDF)
          </a>
          <h3 className="pt-2 font-semibold">Score qualité : {quality.score ?? "–"}/100</h3>
          <p className="text-caption text-ink-muted">
            {quality.components.counts.reviews} avis · {quality.components.counts.tickets} panne(s) · {quality.components.counts.lateCleanings} ménage(s) en retard sur {quality.components.counts.cleanings} · {quality.components.counts.inspectedRooms} pièce(s) inspectée(s), sur 90 jours.
          </p>
        </section>
      </div>

      <section aria-labelledby="rooms" className="mt-8 space-y-3">
        <h2 id="rooms" className="text-title-s font-semibold">
          Pièces et photos de référence
        </h2>
        <ul className="grid gap-4 md:grid-cols-2" data-testid="rooms">
          {rooms.map((r) => (
            <li key={r.id} className="space-y-2 rounded-lg border border-line bg-white p-4">
              <h3 className="font-semibold">{r.name}</h3>
              {r.referenceUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.referenceUrl} alt={`Référence : ${r.name}`} className="aspect-video w-full rounded-sm object-cover" />
              ) : (
                <p className="text-caption text-ink-muted">Pas encore de photo de référence.</p>
              )}
              <ActionForm action={updateRoomAction.bind(null, r.id)} submit="Enregistrer la pièce" label={`Pièce ${r.name}`}>
                <input name="name" defaultValue={r.name} aria-label="Nom de la pièce" className={fieldClass} required maxLength={80} />
                <input name="instructions" defaultValue={r.instructions} aria-label="À vérifier" placeholder="À vérifier (lits faits, coussins…)" className={fieldClass} maxLength={500} />
                <label className="block text-micro font-medium">
                  Photo de référence
                  <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" className="mt-1 block w-full text-body" />
                </label>
              </ActionForm>
              <ActionForm action={deleteRoomAction.bind(null, r.id)} submit="Supprimer la pièce" variant="link" confirmText={`Supprimer « ${r.name} » et ses photos ?`} />
            </li>
          ))}
        </ul>
        <ActionForm action={addRoomAction.bind(null, listing.id)} submit="Ajouter la pièce" label="Ajouter une pièce" className="flex flex-wrap items-end gap-3">
          <input name="name" aria-label="Nouvelle pièce" placeholder="Salon, chambre 1, terrasse…" className={`${fieldClass} max-w-xs`} required maxLength={80} />
          <input name="instructions" aria-label="À vérifier" placeholder="À vérifier" className={`${fieldClass} max-w-sm`} maxLength={500} />
        </ActionForm>
      </section>

      <section aria-labelledby="plans" className="mt-8 space-y-3">
        <h2 id="plans" className="text-title-s font-semibold">
          Maintenance préventive
        </h2>
        <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="plans">
          {plans.map((p) => (
            <li key={p.id} className="space-y-2 p-3">
              <p>
                <strong>{p.label}</strong> ({EQUIPMENT_LABEL[p.equipment]}) · tous les {p.intervalDays} jours · prochaine le {day(p.nextDueOn)}
                {p.lastDoneOn && ` · dernière le ${day(p.lastDoneOn)}`}
                {p.openTaskId && " · tâche en cours"}
                {!p.active && " · en pause"}
              </p>
              <div className="flex flex-wrap gap-3">
                <ActionForm action={updatePlanAction.bind(null, p.id)} submit={p.active ? "Mettre en pause" : "Réactiver"} variant="outline" className="space-y-2">
                  <input type="hidden" name="equipment" value={p.equipment} />
                  <input type="hidden" name="label" value={p.label} />
                  <input type="hidden" name="intervalDays" value={p.intervalDays} />
                  <input type="hidden" name="leadDays" value={p.leadDays} />
                  <input type="hidden" name="nextDueOn" value={p.nextDueOn} />
                  <input type="hidden" name="notes" value={p.notes} />
                  <input type="hidden" name="active" value={p.active ? "off" : "on"} />
                </ActionForm>
                <ActionForm action={deletePlanAction.bind(null, p.id)} submit="Supprimer" variant="link" confirmText={`Supprimer le plan « ${p.label} » ?`} />
              </div>
            </li>
          ))}
        </ul>
        <ActionForm action={addPlanAction.bind(null, listing.id)} submit="Ajouter le plan" label="Ajouter un plan de maintenance" className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
          <select name="equipment" aria-label="Équipement" className={fieldClass} defaultValue="AIR_CONDITIONING">
            {EQUIPMENTS.map((e) => (
              <option key={e} value={e}>
                {EQUIPMENT_LABEL[e]}
              </option>
            ))}
          </select>
          <input name="label" aria-label="Intitulé" placeholder="Entretien climatisation salon" className={fieldClass} required minLength={2} maxLength={120} />
          <input name="intervalDays" aria-label="Tous les (jours)" placeholder="Tous les … jours" className={fieldClass} inputMode="numeric" required />
          <input name="leadDays" aria-label="Rappel (jours avant)" placeholder="Rappel 7 jours avant" className={fieldClass} inputMode="numeric" />
          <input name="nextDueOn" aria-label="Prochaine intervention" type="date" className={fieldClass} required />
          <input name="notes" aria-label="Notes" placeholder="Prestataire, consignes…" className={fieldClass} maxLength={1000} />
        </ActionForm>
      </section>

      <section aria-labelledby="stock" className="mt-8 space-y-3">
        <h2 id="stock" className="text-title-s font-semibold">
          Stocks et consommables
        </h2>
        <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="stock-items">
          {stock.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <span>
                <strong>{i.name}</strong> ({STOCK_CATEGORY_LABEL[i.category]}) · {i.quantity} {i.unit} · minimum {i.minQuantity}
                {i.low && <strong className="text-error"> · à réapprovisionner</strong>}
              </span>
              <ActionForm action={deleteStockItemAction.bind(null, i.id)} submit="Supprimer" variant="link" confirmText={`Supprimer « ${i.name} » ?`} />
            </li>
          ))}
        </ul>
        <ActionForm action={addStockItemAction.bind(null, listing.id)} submit="Ajouter l'article" label="Ajouter un article" className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
          <input name="name" aria-label="Article" placeholder="Draps 2 places, savon…" className={fieldClass} required maxLength={80} />
          <select name="category" aria-label="Catégorie" className={fieldClass} defaultValue="LINEN">
            {STOCK_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {STOCK_CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
          <input name="unit" aria-label="Unité" placeholder="unité, jeu, flacon…" className={fieldClass} maxLength={30} />
          <input name="quantity" aria-label="Quantité" placeholder="Quantité" className={fieldClass} inputMode="numeric" />
          <input name="minQuantity" aria-label="Minimum" placeholder="Minimum" className={fieldClass} inputMode="numeric" />
        </ActionForm>
      </section>
    </AdminPage>
  );
}
