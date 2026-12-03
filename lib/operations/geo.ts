/**
 * Pointage GPS des agents terrain: the position of the agent's phone when a task is started (arrival) and when it is
 * finished (departure) — two readings per task, never a continuous trace. Pure: parsing what the browser sent, the
 * distance to the home, and whether that counts as « sur place ».
 */

export interface TaskPosition {
  lat: number;
  lng: number;
  /** The phone's own estimate of its error, in metres (null when it gave none). */
  accuracyM: number | null;
}

/** Within this distance of the home (plus the reading's own error, capped), the agent is « sur place ». */
export const ON_SITE_METERS = 150;
const ACCURACY_CAP_METERS = 200;

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** What a browser's Geolocation reading must look like; anything else is no position. */
export function parsePosition(input: unknown): TaskPosition | null {
  if (!input || typeof input !== "object") return null;
  const { lat, lng, accuracyM } = input as Record<string, unknown>;
  if (!finite(lat) || !finite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng, accuracyM: finite(accuracyM) && accuracyM >= 0 ? Math.min(Math.round(accuracyM), 100_000) : null };
}

/** Great-circle distance in whole metres (haversine, mean Earth radius). */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h))));
}

/** Whether a reading at `distanceM` of the home is on site, given its accuracy (an imprecise phone is not blamed). */
export function isOnSite(distanceM: number, accuracyM: number | null): boolean {
  return distanceM <= ON_SITE_METERS + Math.min(accuracyM ?? 0, ACCURACY_CAP_METERS);
}

/** 35 → « 35 m », 1240 → « 1,2 km ». */
export function distanceText(m: number): string {
  return m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`;
}
