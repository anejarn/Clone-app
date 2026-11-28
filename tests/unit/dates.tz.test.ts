import { describe, expect, it } from "vitest";
import { todayInTimeZone } from "@/lib/dates";

describe(`todayInTimeZone (process TZ=${process.env.TZ ?? "system"})`, () => {
  it("gives the local calendar date of the zone, independent of the process timezone", () => {
    // Marrakech was UTC+1 outside Ramadan until 20/09/2026: 23:30 UTC on 14 June 2026 was already the 15th there.
    expect(todayInTimeZone("Africa/Casablanca", Date.parse("2026-06-14T23:30:00Z")).toISOString()).toBe("2026-06-15T00:00:00.000Z");
    // During Ramadan 2026 (15 February to 22 March) and for good since 20/09/2026, Morocco is on UTC+0.
    expect(todayInTimeZone("Africa/Casablanca", Date.parse("2026-03-01T23:30:00Z")).toISOString()).toBe("2026-03-01T00:00:00.000Z");
    expect(todayInTimeZone("Africa/Casablanca", Date.parse("2027-06-14T23:30:00Z")).toISOString()).toBe("2027-06-14T00:00:00.000Z");
    expect(todayInTimeZone("America/New_York", Date.parse("2027-03-06T03:00:00Z")).toISOString()).toBe("2027-03-05T00:00:00.000Z");
    expect(todayInTimeZone("Pacific/Kiritimati", Date.parse("2027-12-31T11:00:00Z")).toISOString()).toBe("2028-01-01T00:00:00.000Z");
  });
});
