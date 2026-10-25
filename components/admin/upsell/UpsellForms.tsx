"use client";

import { useActionState } from "react";
import { saveUpsellHomesAction, saveUpsellSettingsAction, type UpsellFormState } from "@/app/admin/conciergerie/propositions/actions";
import { Feedback } from "@/components/admin/guide/GuideForms";
import { SERVICE_CATEGORY_LABEL } from "@/lib/concierge/catalog";
import type { ServiceCategory, StayAdjustment } from "@/lib/generated/prisma/enums";
import { STAY_ADJUSTMENT_LABEL } from "@/lib/upsell/feasibility";
import { UPSELL_MOMENT_HINT, UPSELL_MOMENT_LABEL, type UpsellTrigger } from "@/lib/upsell/moments";

/** « Ventes au bon moment » settings (Lot 9b): the server action checks and audits everything again. */

const card = "rounded-lg border border-line bg-white p-4 md:p-6";
const input = "h-11 w-40 rounded-sm border border-ink-faint bg-white px-3 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink";

export interface MomentRow {
  trigger: UpsellTrigger;
  enabled: boolean;
  serviceIds: string[];
  message: "ON" | "OFF" | "NONE";
}

export interface ServiceChoice {
  id: string;
  title: string;
  category: ServiceCategory;
  active: boolean;
  stayAdjustment: StayAdjustment | null;
}

export function UpsellSettingsForm({ moments, services, prepMinutes }: { moments: MomentRow[]; services: ServiceChoice[]; prepMinutes: number }) {
  const [state, action, pending] = useActionState<UpsellFormState, FormData>(saveUpsellSettingsAction, {});
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4" data-testid="upsell-settings">
      <Feedback state={state} />
      {moments.map((m) => (
        <fieldset key={m.trigger} className={card} data-testid="upsell-moment" data-trigger={m.trigger}>
          <legend className="sr-only">{UPSELL_MOMENT_LABEL[m.trigger]}</legend>
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" name={`on_${m.trigger}`} defaultChecked={m.enabled} className="size-4 accent-brand" />
            {UPSELL_MOMENT_LABEL[m.trigger]}
          </label>
          <p className="mt-1 text-caption text-ink-muted">Suggestion : {UPSELL_MOMENT_HINT[m.trigger]}</p>
          {m.message !== "ON" && (
            <p className="mt-1 text-caption font-semibold text-[#8a4b00]">
              {m.message === "NONE" ? "Aucun message automatique pour ce moment" : "Le message automatique de ce moment est désactivé"} : la proposition n&apos;apparaîtra que dans le guide d&apos;accueil.
            </p>
          )}
          {e[`svc_${m.trigger}`] && <p className="mt-2 text-caption text-error">{e[`svc_${m.trigger}`]}</p>}
          <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
            {services.map((s) => (
              <li key={s.id}>
                <label className="flex items-start gap-2">
                  <input type="checkbox" name={`svc_${m.trigger}`} value={s.id} defaultChecked={m.serviceIds.includes(s.id)} className="mt-1 size-4 accent-brand" />
                  <span>
                    {s.title}
                    <span className="text-caption text-ink-muted">
                      {" "}
                      · {s.stayAdjustment ? STAY_ADJUSTMENT_LABEL[s.stayAdjustment] : SERVICE_CATEGORY_LABEL[s.category]}
                      {!s.active && " · désactivé (pas proposé)"}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      ))}
      <div className={card}>
        <label htmlFor="prepMinutes" className="mb-1 block font-semibold">
          Temps de préparation entre deux séjours (minutes)
        </label>
        <p className="mb-2 text-caption text-ink-muted">
          Ménage et linge : une arrivée anticipée ou un départ tardif n&apos;est proposé que s&apos;il reste ce temps entre le départ d&apos;un voyageur (ou le début du ménage prévu) et l&apos;arrivée
          du suivant. Valeur à confirmer avec l&apos;équipe de ménage.
        </p>
        <input id="prepMinutes" name="prepMinutes" inputMode="numeric" defaultValue={String(prepMinutes)} className={input} aria-invalid={e.prepMinutes ? true : undefined} />
        {e.prepMinutes && <p className="mt-1 text-caption text-error">{e.prepMinutes}</p>}
      </div>
      <button type="submit" disabled={pending} className="inline-flex h-11 items-center rounded-sm bg-brand px-5 font-semibold text-white hover:bg-brand-strong disabled:opacity-60">
        Enregistrer les réglages
      </button>
    </form>
  );
}

export function UpsellHomesForm({ homes }: { homes: { id: string; title: string; upsellEnabled: boolean }[] }) {
  const [state, action, pending] = useActionState<UpsellFormState, FormData>(saveUpsellHomesAction, {});
  return (
    <form action={action} className={`${card} space-y-3`} data-testid="upsell-homes">
      <Feedback state={state} />
      <p className="text-caption text-ink-muted">Décochez un bien pour que ses voyageurs ne reçoivent aucune proposition (ni dans les messages, ni dans le guide).</p>
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {homes.map((h) => (
          <li key={h.id}>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="home" value={h.id} defaultChecked={h.upsellEnabled} className="size-4 accent-brand" />
              {h.title}
            </label>
          </li>
        ))}
      </ul>
      <button type="submit" disabled={pending} className="inline-flex h-11 items-center rounded-sm border border-ink bg-white px-5 font-semibold text-ink hover:bg-surface-2 disabled:opacity-60">
        Enregistrer les biens
      </button>
    </form>
  );
}
