import { guestMad } from "../i18n/format";
import type { ServicePricingModel, StayAdjustment } from "../generated/prisma/enums";
import { guideUrl } from "../guide/token";
import type { GuestLocale } from "../i18n/locales";
import { fill, messages } from "../i18n/messages";
import { formatTimeOfDay } from "../operations/schedule";
import { OFFER_SLUG, type UpsellTrigger } from "./moments";

/**
 * The proposal block added at the end of an automatic message (Lot 9b), pure: one line per service in the guest's
 * language, with its sale price and a link to the guide's services section with that service preselected
 * (/guide/<token>?lang=es&service=<id>&offre=<moment>#services). Never a partner, a partner price or a margin.
 */

export interface ProposedService {
  id: string;
  title: string;
  pricingModel: ServicePricingModel;
  /** Sale price per unit of the pricing model; null on quote. */
  unitPriceCents: number | null;
  /** Early check-in / late check-out: the local time it moves the arrival or departure to. */
  adjustment?: { kind: StayAdjustment; localMinutes: number } | null;
}

/** The guide link that opens the services section with `serviceId` preselected, for the proposal of `trigger`. */
export function offerUrl(origin: string, token: string, locale: string | null, trigger: UpsellTrigger, serviceId: string): string {
  const base = guideUrl(origin, token, locale);
  return `${base}${base.includes("?") ? "&" : "?"}service=${encodeURIComponent(serviceId)}&offre=${OFFER_SLUG[trigger]}#services`;
}

/** « 250 MAD le trajet », « Arrivée dès 13:00 · 300 MAD », « Prix sur devis ». */
export function proposalPriceText(s: ProposedService, locale: GuestLocale): string {
  const m = messages(locale);
  const price = s.pricingModel === "ON_QUOTE" || s.unitPriceCents === null ? m.services.pricing.ON_QUOTE : fill(m.services.pricing[s.pricingModel], { price: guestMad(s.unitPriceCents, locale) });
  if (!s.adjustment) return price;
  const when = fill(s.adjustment.kind === "EARLY_CHECKIN" ? m.proposals.earlyAt : m.proposals.lateUntil, { time: formatTimeOfDay(s.adjustment.localMinutes) });
  return `${when} · ${price}`;
}

/** The text appended to the message: an introduction, then « • title — price » and the link under it, per service. */
export function proposalBlock(services: readonly ProposedService[], ctx: { locale: GuestLocale; origin: string; token: string; trigger: UpsellTrigger }): string {
  if (!services.length) return "";
  const m = messages(ctx.locale).proposals;
  const lines = services.map((s) => `• ${s.title} — ${proposalPriceText(s, ctx.locale)}\n  ${offerUrl(ctx.origin, ctx.token, ctx.locale, ctx.trigger, s.id)}`);
  return [m.messageIntro, ...lines, m.messagePayment].join("\n");
}
