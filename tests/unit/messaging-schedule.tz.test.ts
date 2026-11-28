import { describe, expect, it } from "vitest";
import type { AutoMessageTrigger } from "@/lib/generated/prisma/enums";
import { planStay, triggerInstant, type StayTiming } from "@/lib/messaging/schedule";

/**
 * Automatic messages (Lot 8): when each moment goes, in Marrakech time (UTC+1, UTC+0 during Ramadan 2026: from
 * 15/02 to 22/03), whatever the machine's time zone (this file also runs under UTC+14 and UTC−8), and what happens
 * to a booking written late.
 */

const TZ = "Africa/Casablanca";
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (d: Date | null) => d?.toISOString() ?? null;
const ALL: AutoMessageTrigger[] = ["BOOKING_CONFIRMED", "BEFORE_ARRIVAL_3D", "BEFORE_ARRIVAL_1D", "ARRIVAL_DAY", "MID_STAY", "DEPARTURE_DAY", "AFTER_DEPARTURE_1D"];
const settings = ALL.map((trigger) => ({ trigger, sendAtMinutes: null }));
const stay = (checkIn: string, checkOut: string, bookedAt = "2026-01-09T10:00:00Z"): StayTiming => ({ checkIn: day(checkIn), checkOut: day(checkOut), bookedAt: new Date(bookedAt), checkInMinutes: 15 * 60, checkOutMinutes: 11 * 60, timeZone: TZ });
const at = (t: AutoMessageTrigger, s: StayTiming, sendAtMinutes: number | null = null) => iso(triggerInstant({ trigger: t, sendAtMinutes }, s));

describe("moments of a stay", () => {
  it("outside Ramadan (UTC+1)", () => {
    const s = stay("2026-01-28", "2026-02-02");
    expect(at("BEFORE_ARRIVAL_3D", s)).toBe("2026-01-25T09:00:00.000Z");
    expect(at("BEFORE_ARRIVAL_1D", s)).toBe("2026-01-27T09:00:00.000Z");
    expect(at("ARRIVAL_DAY", s)).toBe("2026-01-28T08:00:00.000Z");
    // 5 nights: the middle night is check-in + 2.
    expect(at("MID_STAY", s)).toBe("2026-01-30T09:00:00.000Z");
    expect(at("DEPARTURE_DAY", s)).toBe("2026-02-02T07:00:00.000Z");
    expect(at("AFTER_DEPARTURE_1D", s)).toBe("2026-02-03T10:00:00.000Z");
    expect(at("BOOKING_CONFIRMED", s)).toBe("2026-01-09T10:00:00.000Z");
  });

  it("during Ramadan (UTC+0), and across the clock change", () => {
    const s = stay("2026-02-28", "2026-03-04");
    expect(at("BEFORE_ARRIVAL_1D", s)).toBe("2026-02-27T10:00:00.000Z");
    expect(at("ARRIVAL_DAY", s)).toBe("2026-02-28T09:00:00.000Z");
    // J-3 on 06/02 is still UTC+1; arrival on 09/02 is UTC+0.
    const across = stay("2026-02-17", "2026-02-19");
    expect(at("BEFORE_ARRIVAL_3D", across)).toBe("2026-02-14T09:00:00.000Z");
    expect(at("ARRIVAL_DAY", across)).toBe("2026-02-17T09:00:00.000Z");
    // Back to UTC+1 on 22/03.
    expect(at("AFTER_DEPARTURE_1D", stay("2026-03-18", "2026-03-21"))).toBe("2026-03-22T10:00:00.000Z");
  });

  it("mid-stay only from 4 nights; the departure reminder stays an hour before check-out; the template's time wins", () => {
    expect(at("MID_STAY", stay("2026-01-28", "2026-01-31"))).toBeNull();
    expect(at("MID_STAY", stay("2026-01-28", "2026-02-01"))).toBe("2026-01-30T09:00:00.000Z");
    expect(at("DEPARTURE_DAY", stay("2026-01-28", "2026-02-01"), 12 * 60)).toBe("2026-02-01T09:00:00.000Z");
    expect(at("BEFORE_ARRIVAL_1D", stay("2026-01-28", "2026-02-01"), 18 * 60 + 30)).toBe("2026-01-27T17:30:00.000Z");
  });
});

describe("planning, late bookings", () => {
  const byTrigger = (items: ReturnType<typeof planStay>) => Object.fromEntries(items.map((i) => [i.trigger, i.skip ?? (i.catchUp ? "NOW" : iso(i.scheduledAt))]));

  it("a booking well ahead: confirmation now, everything else at its time", () => {
    const now = new Date("2026-01-09T10:00:00Z");
    const p = byTrigger(planStay(stay("2026-01-28", "2026-02-02", now.toISOString()), settings, now));
    expect(p).toEqual({
      BOOKING_CONFIRMED: now.toISOString(),
      BEFORE_ARRIVAL_3D: "2026-01-25T09:00:00.000Z",
      BEFORE_ARRIVAL_1D: "2026-01-27T09:00:00.000Z",
      ARRIVAL_DAY: "2026-01-28T08:00:00.000Z",
      MID_STAY: "2026-01-30T09:00:00.000Z",
      DEPARTURE_DAY: "2026-02-02T07:00:00.000Z",
      AFTER_DEPARTURE_1D: "2026-02-03T10:00:00.000Z",
    });
  });

  it("confirmed two days before: J-3 is skipped (covered by the confirmation), J-1 goes at its time", () => {
    const now = new Date("2026-01-26T12:00:00Z");
    const p = byTrigger(planStay(stay("2026-01-28", "2026-01-30", now.toISOString()), settings, now));
    expect(p.BOOKING_CONFIRMED).toBe(now.toISOString());
    expect(p.BEFORE_ARRIVAL_3D).toBe("COVERED");
    expect(p.BEFORE_ARRIVAL_1D).toBe("2026-01-27T09:00:00.000Z");
    expect(p.MID_STAY).toBe("SHORT_STAY");
  });

  it("confirmed on the arrival morning: the confirmation only, then departure and review", () => {
    const now = new Date("2026-01-28T10:30:00Z");
    const p = byTrigger(planStay(stay("2026-01-28", "2026-01-30", now.toISOString()), settings, now));
    expect(p).toMatchObject({ BOOKING_CONFIRMED: now.toISOString(), BEFORE_ARRIVAL_3D: "COVERED", BEFORE_ARRIVAL_1D: "COVERED", ARRIVAL_DAY: "COVERED", DEPARTURE_DAY: "2026-01-30T07:00:00.000Z" });
  });

  it("a stay planned again after a moment passed (no confirmation): the latest pre-arrival one is caught up once, the rest late", () => {
    const now = new Date("2026-01-27T12:00:00Z");
    const p = byTrigger(planStay(stay("2026-01-28", "2026-01-30", "2026-01-09T10:00:00Z"), settings, now, { withConfirmation: false }));
    expect(p.BOOKING_CONFIRMED).toBe("LATE");
    expect(p.BEFORE_ARRIVAL_3D).toBe("COVERED");
    expect(p.BEFORE_ARRIVAL_1D).toBe("NOW");
    // After the arrival time, J-1 is useless.
    const later = byTrigger(planStay(stay("2026-01-28", "2026-01-30", "2026-01-09T10:00:00Z"), settings, new Date("2026-01-28T15:00:00Z"), { withConfirmation: false }));
    expect(later).toMatchObject({ BEFORE_ARRIVAL_1D: "LATE", ARRIVAL_DAY: "NOW" });
  });

  it("a confirmation planned more than a day after the booking was written is late", () => {
    const now = new Date("2026-01-11T10:00:00Z");
    expect(byTrigger(planStay(stay("2026-01-28", "2026-01-30", "2026-01-09T10:00:00Z"), settings, now)).BOOKING_CONFIRMED).toBe("LATE");
  });
});
