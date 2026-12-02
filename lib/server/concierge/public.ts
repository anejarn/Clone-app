import "server-only";
import type { ServiceCategory, ServicePricingModel } from "@/lib/generated/prisma/enums";
import type { GuestLocale } from "@/lib/i18n/locales";
import { pickLocalized } from "@/lib/i18n/localized";
import { db } from "../db";

/**
 * The concierge catalogue as the public site shows it (home page, /services): what a guest can order once they have
 * booked — titles and descriptions in the page's language, the SALE price only. Never the partner, its price or the
 * margin. Early check-in / late check-out and extra cleaning are left out: they only make sense inside a stay.
 */
export interface PublicService {
  id: string;
  category: ServiceCategory;
  title: string;
  description: string | null;
  pricingModel: ServicePricingModel;
  /** Sale price per unit of the pricing model, in centimes; null on quote. */
  priceCents: number | null;
}

const SHOWN: ServiceCategory[] = ["ACTIVITY", "CAR", "TRANSFER", "CHEF", "HAMMAM", "GROCERIES"];

export async function publicServices(organizationId: string, locale: GuestLocale, take = 12): Promise<PublicService[]> {
  const rows = await db.service.findMany({
    where: { organizationId, active: true, stayAdjustment: null, category: { in: SHOWN } },
    select: { id: true, category: true, title: true, description: true, pricingModel: true, salePriceCents: true },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    take,
  });
  return rows
    .map((s) => ({
      id: s.id,
      category: s.category,
      title: pickLocalized(s.title, locale)?.text ?? "",
      description: pickLocalized(s.description, locale)?.text ?? null,
      pricingModel: s.pricingModel,
      priceCents: s.pricingModel === "ON_QUOTE" ? null : s.salePriceCents,
    }))
    .filter((s) => s.title);
}
