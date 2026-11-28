import type { EquipmentKind, InspectionKind, MandateStatus, OwnerResidency, StockCategory } from "../generated/prisma/enums";

export const EQUIPMENT_LABEL: Record<EquipmentKind, string> = {
  AIR_CONDITIONING: "Climatisation",
  WATER_HEATER: "Chauffe-eau",
  POOL: "Piscine",
  BOILER: "Chaudière",
  GARDEN: "Jardin",
  APPLIANCE: "Électroménager",
  OTHER: "Autre équipement",
};

export const STOCK_CATEGORY_LABEL: Record<StockCategory, string> = {
  LINEN: "Linge",
  AMENITIES: "Produits d'accueil",
  CLEANING: "Produits ménagers",
  KITCHEN: "Cuisine",
  OTHER: "Autre",
};

export const INSPECTION_KIND_LABEL: Record<InspectionKind, string> = { ROUTINE: "Inspection", SPOT_CHECK: "Contrôle aléatoire" };

export const MANDATE_STATUS_LABEL: Record<MandateStatus, string> = {
  ACTIVE: "En cours",
  TERMINATION_REQUESTED: "Résiliation demandée",
  TERMINATED: "Terminé",
};

export const RESIDENCY_LABEL: Record<OwnerResidency, string> = { RESIDENT: "Résident au Maroc", NON_RESIDENT: "Non-résident" };
