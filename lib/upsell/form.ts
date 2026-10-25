import { ID_RE } from "../server/schemas";
import { UPSELL_TRIGGERS, type UpsellTrigger } from "./moments";

/**
 * The « ventes au bon moment » settings form (Lot 9b), pure. Per moment: `on_<TRIGGER>` ("on" = proposals on) and
 * `svc_<TRIGGER>` repeated (one per service ticked, in the catalogue's order); `prepMinutes` the preparation time.
 * The server then checks the services are the organization's.
 */

export const UPSELL_LIMITS = { maxServicesPerMoment: 20, minPrepMinutes: 30, maxPrepMinutes: 720 } as const;

export interface UpsellSettingsInput {
  moments: { trigger: UpsellTrigger; enabled: boolean; serviceIds: string[] }[];
  prepMinutes: number;
}

export function parseUpsellSettingsForm(get: (name: string) => string, getAll: (name: string) => string[]): { ok: true; input: UpsellSettingsInput } | { ok: false; fieldErrors: Record<string, string> } {
  const e: Record<string, string> = {};
  const moments = UPSELL_TRIGGERS.map((trigger) => {
    const ids = [...new Set(getAll(`svc_${trigger}`).map((s) => s.trim()).filter(Boolean))];
    if (ids.some((id) => !ID_RE.test(id))) e[`svc_${trigger}`] = "Services : choisissez dans la liste";
    if (ids.length > UPSELL_LIMITS.maxServicesPerMoment) e[`svc_${trigger}`] = `Services : ${UPSELL_LIMITS.maxServicesPerMoment} au maximum par moment`;
    const enabled = get(`on_${trigger}`) === "on";
    if (enabled && ids.length === 0) e[`svc_${trigger}`] = "Choisissez au moins un service, ou désactivez ce moment";
    return { trigger, enabled, serviceIds: ids };
  });
  const raw = get("prepMinutes").trim();
  const prepMinutes = /^\d{1,4}$/.test(raw) ? Number(raw) : NaN;
  if (!(prepMinutes >= UPSELL_LIMITS.minPrepMinutes && prepMinutes <= UPSELL_LIMITS.maxPrepMinutes)) {
    e.prepMinutes = `Temps de préparation : entre ${UPSELL_LIMITS.minPrepMinutes} et ${UPSELL_LIMITS.maxPrepMinutes} minutes`;
  }
  if (Object.keys(e).length) return { ok: false, fieldErrors: e };
  return { ok: true, input: { moments, prepMinutes } };
}
