import { describe, expect, it } from "vitest";
import { earlyCheckin, lateCheckout, type FeasibilityInput, type PrepTask } from "@/lib/upsell/feasibility";
import { localInstant } from "@/lib/operations/schedule";

/**
 * Early check-in / late check-out against the cleaning schedule (Lot 9b), in Marrakech time (UTC+1, UTC+0 during
 * Ramadan 2026: 15/02 → 22/03) whatever the machine's time zone (this file also runs under UTC+14 and UTC−8).
 * Check-in 15:00, check-out 11:00, preparation 180 minutes.
 */

const TZ = "Africa/Casablanca";
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const times = { checkInMinutes: 15 * 60, checkOutMinutes: 11 * 60 };
const at = (d: string, minutes: number) => localInstant(day(d), minutes, TZ);

function input(over: Partial<FeasibilityInput> = {}): FeasibilityInput {
  return { stay: { id: "B", checkIn: day("2026-01-28"), checkOut: day("2026-01-31") }, times, timeZone: TZ, prepMinutes: 180, neighbours: [], tasks: [], asked: [], ...over };
}
const task = (over: Partial<PrepTask>): PrepTask => ({ bookingId: "B", type: "LINEN", scheduledDate: day("2026-01-28"), startsAt: at("2026-01-28", 11 * 60), status: "TODO", ...over });
const previous = { bookingId: "A", checkIn: day("2026-01-25"), checkOut: day("2026-01-28"), times };
const next = { bookingId: "C", checkIn: day("2026-01-31"), checkOut: day("2026-02-03"), times };

describe("early check-in", () => {
  it("a home empty the night before, nothing left to do: ready at once, at the earlier time", () => {
    const r = earlyCheckin(input(), 180);
    expect(r).toEqual({ ok: true, day: day("2026-01-28"), minutes: 12 * 60, at: at("2026-01-28", 12 * 60) });
    expect(r.ok && r.at.toISOString()).toBe("2026-01-28T11:00:00.000Z");
  });

  it("linen still to do from 11:00: an arrival at 14:00 fits (11:00 + 3 h), 13:00 doesn't", () => {
    const i = input({ tasks: [task({})] });
    expect(earlyCheckin(i, 60)).toMatchObject({ ok: true, minutes: 14 * 60 });
    expect(earlyCheckin(i, 120)).toEqual({ ok: false, reason: "NOT_READY" });
    // The team moved the linen to 09:00 in Opérations: 12:00 becomes possible.
    expect(earlyCheckin(input({ tasks: [task({ startsAt: at("2026-01-28", 9 * 60) })] }), 180)).toMatchObject({ ok: true, minutes: 12 * 60 });
    // Done already: any time of the day.
    expect(earlyCheckin(input({ tasks: [task({ status: "DONE" })] }), 300)).toMatchObject({ ok: true, minutes: 10 * 60 });
  });

  it("a guest leaving the same day: their check-out (and late check-out asked) + the preparation", () => {
    const cleaning = task({ bookingId: "A", type: "CLEANING", startsAt: at("2026-01-28", 11 * 60) });
    const i = input({ neighbours: [previous], tasks: [cleaning] });
    expect(earlyCheckin(i, 60)).toMatchObject({ ok: true, minutes: 14 * 60 });
    expect(earlyCheckin(i, 61)).toEqual({ ok: false, reason: "NOT_READY" });
    // The previous guest asked to leave at 12:00: 15:00 at the earliest, so no early check-in.
    expect(earlyCheckin({ ...i, asked: [{ bookingId: "A", kind: "LATE_CHECKOUT", minutes: 60 }] }, 60)).toEqual({ ok: false, reason: "NOT_READY" });
    // The cleaning is done: the home is ready.
    expect(earlyCheckin({ ...i, tasks: [{ ...cleaning, status: "DONE" }] }, 240)).toMatchObject({ ok: true, minutes: 11 * 60 });
    // An owner leaving (no cleaning task): their check-out + the preparation.
    expect(earlyCheckin(input({ neighbours: [previous] }), 60)).toMatchObject({ ok: true });
    expect(earlyCheckin(input({ neighbours: [previous] }), 120)).toEqual({ ok: false, reason: "NOT_READY" });
  });

  it("a cleaning of an earlier day still to do: refused; outside the day: refused", () => {
    expect(earlyCheckin(input({ tasks: [task({ bookingId: "A", type: "CLEANING", scheduledDate: day("2026-01-27"), status: "IN_PROGRESS" })] }), 60)).toEqual({ ok: false, reason: "LATE_CLEANING" });
    expect(earlyCheckin(input(), 15 * 60 + 1)).toEqual({ ok: false, reason: "OUT_OF_DAY" });
    expect(earlyCheckin(input(), 0)).toEqual({ ok: false, reason: "OUT_OF_DAY" });
  });

  it("during Ramadan (UTC+0) the local time stays the same", () => {
    const r = earlyCheckin(input({ stay: { id: "B", checkIn: day("2026-02-28"), checkOut: day("2026-03-03") } }), 120);
    expect(r.ok && r.at.toISOString()).toBe("2026-02-28T13:00:00.000Z");
  });
});

describe("late check-out", () => {
  it("nobody arriving that day: any time of the day", () => {
    expect(lateCheckout(input(), 180)).toEqual({ ok: true, day: day("2026-01-31"), minutes: 14 * 60, at: at("2026-01-31", 14 * 60) });
    expect(lateCheckout(input(), 13 * 60)).toEqual({ ok: false, reason: "OUT_OF_DAY" });
  });

  it("a guest arriving the same day at 15:00: at most 12:00 (12:00 + 3 h ≤ 15:00)", () => {
    const i = input({ neighbours: [next] });
    expect(lateCheckout(i, 60)).toMatchObject({ ok: true, minutes: 12 * 60 });
    expect(lateCheckout(i, 90)).toEqual({ ok: false, reason: "NEXT_ARRIVAL" });
    // The next guest asked to arrive at 14:00: no late check-out left.
    expect(lateCheckout({ ...i, asked: [{ bookingId: "C", kind: "EARLY_CHECKIN", minutes: 60 }] }, 60)).toEqual({ ok: false, reason: "NEXT_ARRIVAL" });
    // A shorter preparation time leaves more.
    expect(lateCheckout({ ...i, prepMinutes: 60 }, 180)).toMatchObject({ ok: true, minutes: 14 * 60 });
  });

  it("once the departure's cleaning has started: refused", () => {
    expect(lateCheckout(input({ tasks: [task({ type: "CLEANING", scheduledDate: day("2026-01-31"), status: "IN_PROGRESS" })] }), 60)).toEqual({ ok: false, reason: "CLEANING_STARTED" });
  });
});
