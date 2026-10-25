import "server-only";
import type { GuestLocale } from "@/lib/i18n/locales";
import type { StayTimes } from "@/lib/operations/schedule";
import { proposalPriceText } from "@/lib/upsell/message";
import { currentMoments, isUpsellTrigger, OFFER_SLUG, type UpsellTrigger } from "@/lib/upsell/moments";
import { proposableServices } from "@/lib/upsell/proposals";
import { db } from "../db";

/**
 * « Ventes au bon moment » in the guest's welcome guide (Lot 9b): the proposals of the moments the stay is in now
 * (lib/upsell/moments.ts currentMoments: from the moment's time until the arrival, or the departure), the latest moment
 * first, each service once. Same rules as the automatic messages (lib/upsell/proposals.ts): the home not opted out,
 * active services of the link's organization, early check-in / late check-out only when the cleaning schedule allows
 * it. Built field by field: titles and sale prices only.
 */

export interface GuestProposal {
  trigger: UpsellTrigger;
  /** The moment in the request form (?offre=…), so that the request counts for this proposal. */
  slug: string;
  services: { id: string; title: string; priceText: string }[];
}

export async function guideProposals(
  link: { organizationId: string; bookingId: string },
  b: { checkIn: Date; checkOut: Date; createdAt: Date; listing: { place: { timezone: string } }; times: StayTimes },
  locale: GuestLocale,
  now: Date,
): Promise<GuestProposal[]> {
  const settings = await db.upsellSetting.findMany({ where: { organizationId: link.organizationId, enabled: true }, select: { trigger: true, serviceIds: true } });
  const usable = settings.filter((s) => isUpsellTrigger(s.trigger) && s.serviceIds.length > 0);
  if (!usable.length) return [];
  const templates = await db.messageTemplate.findMany({ where: { organizationId: link.organizationId, trigger: { in: usable.map((s) => s.trigger) } }, select: { trigger: true, sendAtMinutes: true } });
  const timing = { checkIn: b.checkIn, checkOut: b.checkOut, bookedAt: b.createdAt, ...b.times, timeZone: b.listing.place.timezone };
  const moments = currentMoments(
    usable.map((s) => ({ trigger: s.trigger as UpsellTrigger, sendAtMinutes: templates.find((t) => t.trigger === s.trigger)?.sendAtMinutes ?? null })),
    timing,
    now,
  );
  const seen = new Set<string>();
  const out: GuestProposal[] = [];
  for (const trigger of moments) {
    const ids = usable.find((s) => s.trigger === trigger)!.serviceIds.filter((id) => !seen.has(id));
    const services = await proposableServices(db, link.bookingId, ids, { now, locale });
    for (const s of services) seen.add(s.id);
    if (services.length) out.push({ trigger, slug: OFFER_SLUG[trigger], services: services.map((s) => ({ id: s.id, title: s.title, priceText: proposalPriceText(s, locale) })) });
  }
  return out;
}
