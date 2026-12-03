import { describe, expect, it } from "vitest";
import { distanceMeters, distanceText, isOnSite, ON_SITE_METERS, parsePosition } from "@/lib/operations/geo";

/** Pointage GPS (lib/operations/geo.ts): what counts as a position, distances, « sur place ». */

describe("a position sent by the phone", () => {
  it("needs a latitude and a longitude in range; the accuracy is optional", () => {
    expect(parsePosition({ lat: 31.63, lng: -7.99, accuracyM: 12.4 })).toEqual({ lat: 31.63, lng: -7.99, accuracyM: 12 });
    expect(parsePosition({ lat: 31.63, lng: -7.99 })).toEqual({ lat: 31.63, lng: -7.99, accuracyM: null });
    expect(parsePosition({ lat: 31.63, lng: -7.99, accuracyM: -3 })?.accuracyM).toBeNull();
    for (const bad of [null, undefined, "31.63,-7.99", {}, { lat: "31", lng: -7 }, { lat: 91, lng: 0 }, { lat: 0, lng: 181 }, { lat: Number.NaN, lng: 0 }, { lat: Infinity, lng: 0 }]) expect(parsePosition(bad)).toBeNull();
  });
});

describe("distances", () => {
  const jemaa = { lat: 31.6258, lng: -7.9891 };
  it("in whole metres, by the great circle", () => {
    expect(distanceMeters(jemaa, jemaa)).toBe(0);
    // One thousandth of a degree of latitude is about 111 m everywhere.
    expect(distanceMeters(jemaa, { lat: jemaa.lat + 0.001, lng: jemaa.lng })).toBe(111);
    // Jemaa el-Fna → Marrakech-Menara airport: about 5 km.
    const d = distanceMeters(jemaa, { lat: 31.6069, lng: -8.0363 });
    expect(d).toBeGreaterThan(4_800);
    expect(d).toBeLessThan(5_100);
  });

  it("« 35 m », « 1,2 km »", () => {
    expect(distanceText(35)).toBe("35 m");
    expect(distanceText(999)).toBe("999 m");
    expect(distanceText(1_240)).toBe("1,2 km");
  });
});

describe("on site", () => {
  it("within the radius, widened by the reading's own error (capped)", () => {
    expect(isOnSite(ON_SITE_METERS, null)).toBe(true);
    expect(isOnSite(ON_SITE_METERS + 1, null)).toBe(false);
    expect(isOnSite(ON_SITE_METERS + 60, 80)).toBe(true);
    // A very vague reading does not excuse being kilometres away.
    expect(isOnSite(2_000, 5_000)).toBe(false);
  });
});
