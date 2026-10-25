import type { ReviewSource } from "../generated/prisma/enums";

/** Reviews (Lot 9b): French labels for the back-office. Pure. */

export const REVIEW_SOURCES: readonly ReviewSource[] = ["SITE", "GUIDE", "AIRBNB", "BOOKING", "AGODA", "TRIPCOM", "EXPEDIA", "OTHER"];

/** The sources the team types in by hand (a platform's review copied from its app). */
export const TYPED_REVIEW_SOURCES = ["AIRBNB", "BOOKING", "AGODA", "TRIPCOM", "EXPEDIA", "OTHER"] as const satisfies readonly ReviewSource[];
export type TypedReviewSource = (typeof TYPED_REVIEW_SOURCES)[number];

export const REVIEW_SOURCE_LABEL: Record<ReviewSource, string> = {
  SITE: "Site Sigma",
  GUIDE: "Guide d'accueil",
  AIRBNB: "Airbnb",
  BOOKING: "Booking.com",
  AGODA: "Agoda",
  TRIPCOM: "Trip.com",
  EXPEDIA: "Expedia",
  OTHER: "Autre plateforme",
};

/** URL values of the source filter (?source=airbnb). */
export const REVIEW_SOURCE_PARAM: Record<string, ReviewSource> = { site: "SITE", guide: "GUIDE", airbnb: "AIRBNB", booking: "BOOKING", agoda: "AGODA", tripcom: "TRIPCOM", expedia: "EXPEDIA", autre: "OTHER" };

/** The booking source a typed platform review matches (to find its stay by the platform's code). */
export const BOOKING_SOURCE_OF: Partial<Record<ReviewSource, "AIRBNB" | "BOOKING" | "AGODA" | "TRIPCOM" | "EXPEDIA">> = {
  AIRBNB: "AIRBNB",
  BOOKING: "BOOKING",
  AGODA: "AGODA",
  TRIPCOM: "TRIPCOM",
  EXPEDIA: "EXPEDIA",
};
