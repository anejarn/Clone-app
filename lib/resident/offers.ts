import type { ResidentServiceKind } from "@/lib/generated/prisma/enums";

/**
 * Services aux résidents (V2-6): the catalogue's texts and check-lists. Labels and descriptions are localized JSON
 * { fr, ar?, en?, es? } typed by the team (French required); the resident sees their language, else French. The
 * check-list of an offer is copied onto each task it creates ([{ label, requiresPhoto }], French, like the operations'
 * templates); without one, the kind's default below.
 */

export const RESIDENT_KINDS = ["MAINTENANCE", "GAS", "CLEANING", "MONITORING"] as const satisfies readonly ResidentServiceKind[];
export const LABEL_LOCALES = ["fr", "ar", "en", "es"] as const;
export type LabelLocale = (typeof LABEL_LOCALES)[number];
export type Localized = Partial<Record<LabelLocale, string>> & { fr: string };

export function readLocalized(v: unknown): Localized {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const out: Localized = { fr: typeof o.fr === "string" ? o.fr : "" };
  for (const l of LABEL_LOCALES) if (l !== "fr" && typeof o[l] === "string" && (o[l] as string).trim()) out[l] = (o[l] as string).trim();
  return out;
}

export function pickText(v: unknown, locale: string): string {
  const o = readLocalized(v);
  return (o[locale as LabelLocale] ?? "").trim() || o.fr;
}

export interface ChecklistItem {
  label: string;
  requiresPhoto: boolean;
}

export const DEFAULT_RESIDENT_CHECKLISTS: Record<ResidentServiceKind, ChecklistItem[]> = {
  MAINTENANCE: [
    { label: "Constat à l'arrivée", requiresPhoto: true },
    { label: "Intervention réalisée et testée", requiresPhoto: false },
    { label: "Photo après intervention", requiresPhoto: true },
    { label: "Lieux laissés propres", requiresPhoto: false },
  ],
  GAS: [
    { label: "Bonbonne(s) livrée(s) et branchée(s)", requiresPhoto: false },
    { label: "Test d'étanchéité (eau savonneuse)", requiresPhoto: false },
    { label: "Paiement à la livraison encaissé ou signalé", requiresPhoto: false },
  ],
  CLEANING: [
    { label: "Pièces de vie : poussière, sols", requiresPhoto: false },
    { label: "Cuisine", requiresPhoto: true },
    { label: "Salle de bain", requiresPhoto: true },
    { label: "Poubelles sorties", requiresPhoto: false },
  ],
  MONITORING: [
    { label: "Porte et serrure en bon état", requiresPhoto: true },
    { label: "Pas de fuite (cuisine, salle de bain, chauffe-eau)", requiresPhoto: true },
    { label: "Aération des pièces", requiresPhoto: false },
    { label: "Compteurs relevés", requiresPhoto: true },
    { label: "Courrier relevé", requiresPhoto: false },
    { label: "Photo de chaque pièce", requiresPhoto: true },
  ],
};

export function readChecklist(v: unknown): ChecklistItem[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x) => {
    const i = x as Partial<ChecklistItem>;
    const label = typeof i?.label === "string" ? i.label.trim().slice(0, 200) : "";
    return label ? [{ label, requiresPhoto: i.requiresPhoto === true }] : [];
  });
}

/** One item a line; a line ending with « [photo] » requires a photo (the catalogue form). */
export function parseChecklist(text: unknown): ChecklistItem[] {
  if (typeof text !== "string") return [];
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 30)
    .map((l) => {
      const photo = /\[photo\]\s*$/i.test(l);
      return { label: l.replace(/\[photo\]\s*$/i, "").trim().slice(0, 200), requiresPhoto: photo };
    })
    .filter((i) => i.label);
}

export function checklistText(items: readonly ChecklistItem[]): string {
  return items.map((i) => (i.requiresPhoto ? `${i.label} [photo]` : i.label)).join("\n");
}
