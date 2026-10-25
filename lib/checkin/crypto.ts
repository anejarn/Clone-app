import type { TravelerContext } from "@/lib/secrets/identity";

/**
 * The identity envelope of an online check-in's signature evidence (Lot 9a: typed name, IP hash, user agent) is bound
 * to its organization and stay, under a traveller id no fiche can have (fiche ids are « trv… » or cuids): copied onto
 * another stay or a fiche, it doesn't decrypt.
 */
export const SIGNATURE_TRAVELER_ID = "online-checkin-signature";

export function signatureContext(organizationId: string, bookingId: string): TravelerContext {
  return { organizationId, bookingId, travelerId: SIGNATURE_TRAVELER_ID };
}
