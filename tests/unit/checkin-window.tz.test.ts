import { describe, expect, it } from "vitest";
import { checkinClosesAt, checkinPhase } from "@/lib/checkin/window";

/**
 * The online check-in's window (Lot 9a, lib/checkin/window.ts): open from the guide link until the end of the arrival
 * day in Marrakech (UTC+1; UTC+0 during Ramadan 2027, 07/02 03:00 → 14/03 02:00), closed for a cancelled stay, locked
 * once validated. Also run under far-off server time zones: never depends on the server's zone.
 */

const TZ = "Africa/Casablanca";
const day = (s: string) => new Date(`${s}T00:00:00Z`);

describe("online check-in window", () => {
  it("closes at local midnight ending the arrival day (UTC+1 outside Ramadan)", () => {
    const closes = checkinClosesAt(day("2026-11-10"), TZ);
    expect(closes.toISOString()).toBe("2026-11-10T23:00:00.000Z");
    expect(checkinPhase({ validated: false, cancelled: false, closesAt: closes, now: new Date("2026-11-10T22:59:59.999Z") })).toBe("OPEN");
    expect(checkinPhase({ validated: false, cancelled: false, closesAt: closes, now: new Date("2026-11-10T23:00:00.000Z") })).toBe("CLOSED");
  });

  it("during Ramadan (UTC+0): midnight local = midnight UTC", () => {
    expect(checkinClosesAt(day("2027-02-20"), TZ).toISOString()).toBe("2027-02-21T00:00:00.000Z");
  });

  it("is open weeks ahead (from the booking's confirmation, the link's issue), never once validated or cancelled", () => {
    const closes = checkinClosesAt(day("2027-05-01"), TZ);
    const early = new Date("2027-03-01T08:00:00Z");
    expect(checkinPhase({ validated: false, cancelled: false, closesAt: closes, now: early })).toBe("OPEN");
    expect(checkinPhase({ validated: true, cancelled: false, closesAt: closes, now: early })).toBe("VALIDATED");
    expect(checkinPhase({ validated: true, cancelled: false, closesAt: closes, now: new Date("2027-06-01T00:00:00Z") })).toBe("VALIDATED");
    expect(checkinPhase({ validated: false, cancelled: true, closesAt: closes, now: early })).toBe("CLOSED");
  });
});
