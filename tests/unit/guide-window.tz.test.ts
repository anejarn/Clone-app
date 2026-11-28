import { describe, expect, it } from "vitest";
import { canRevealForTask } from "@/lib/guide/access";
import { accessState, accessWindow, guideLinkAlive } from "@/lib/guide/window";
import { DEFAULT_STAY_TIMES } from "@/lib/operations/schedule";

/**
 * When guests see their access codes (lib/guide/window.ts): from check-in time on arrival day to check-out time on
 * departure day, Marrakech time (UTC+1 until 20/09/2026, UTC+0 for good since; UTC+0 during Ramadan: in 2026 from 15/02 03:00 to 22/03 02:00). Also run
 * under far-off server time zones (*.tz.test.ts): the result never depends on the server's zone.
 */

const TZ = "Africa/Casablanca";
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const at = (s: string) => new Date(s);
const win = (checkIn: string, checkOut: string, times = DEFAULT_STAY_TIMES) => accessWindow({ checkIn: day(checkIn), checkOut: day(checkOut) }, times, TZ);

describe("access window", () => {
  it("outside Ramadan: 15:00 local = 14:00 UTC on arrival, 11:00 local = 10:00 UTC on departure", () => {
    const w = win("2025-11-18", "2025-11-21");
    expect(w.opensAt.toISOString()).toBe("2025-11-18T14:00:00.000Z");
    expect(w.closesAt.toISOString()).toBe("2025-11-21T10:00:00.000Z");
    expect(accessState(w, at("2025-11-18T13:59:59.999Z"))).toBe("BEFORE");
    expect(accessState(w, at("2025-11-18T14:00:00.000Z"))).toBe("OPEN");
    expect(accessState(w, at("2025-11-20T23:00:00.000Z"))).toBe("OPEN");
    expect(accessState(w, at("2025-11-21T09:59:59.999Z"))).toBe("OPEN");
    expect(accessState(w, at("2025-11-21T10:00:00.000Z"))).toBe("AFTER");
  });

  it("during Ramadan (UTC+0): 15:00 local = 15:00 UTC", () => {
    const w = win("2026-02-28", "2026-03-03");
    expect(w.opensAt.toISOString()).toBe("2026-02-28T15:00:00.000Z");
    expect(w.closesAt.toISOString()).toBe("2026-03-03T11:00:00.000Z");
    expect(accessState(w, at("2026-02-28T14:30:00Z"))).toBe("BEFORE");
    expect(accessState(w, at("2026-03-03T10:30:00Z"))).toBe("OPEN");
  });

  it("across the changes of time: arriving before Ramadan, leaving during it, and the other way", () => {
    // Clocks go back on 15/02/2026 at 03:00: arrival at UTC+1, departure at UTC+0.
    const w1 = win("2026-02-13", "2026-02-16");
    expect(w1.opensAt.toISOString()).toBe("2026-02-13T14:00:00.000Z");
    expect(w1.closesAt.toISOString()).toBe("2026-02-16T11:00:00.000Z");
    // Arriving the day of the change: check-in at 15:00 is after it (UTC+0).
    expect(win("2026-02-15", "2026-02-17").opensAt.toISOString()).toBe("2026-02-15T15:00:00.000Z");
    // Clocks go forward on 22/03/2026 at 02:00: arrival at UTC+0, departure on that day at UTC+1.
    const w2 = win("2026-03-20", "2026-03-22");
    expect(w2.opensAt.toISOString()).toBe("2026-03-20T15:00:00.000Z");
    expect(w2.closesAt.toISOString()).toBe("2026-03-22T10:00:00.000Z");
  });

  it("uses the home's own times", () => {
    const w = win("2025-11-18", "2025-11-19", { checkInMinutes: 13 * 60 + 30, checkOutMinutes: 12 * 60 });
    expect(w.opensAt.toISOString()).toBe("2025-11-18T12:30:00.000Z");
    expect(w.closesAt.toISOString()).toBe("2025-11-19T11:00:00.000Z");
  });

  it("keeps the link working 30 days after check-out time, codes hidden", () => {
    const w = win("2025-11-18", "2025-11-21");
    expect(guideLinkAlive(w, at("2025-12-21T09:59:00Z"))).toBe(true);
    expect(guideLinkAlive(w, at("2025-12-21T10:00:00Z"))).toBe(false);
  });
});

describe("codes from a task's page", () => {
  const today = day("2025-11-18");
  const task = (over: Partial<{ assigneeId: string | null; scheduledDate: Date; status: string }> = {}) => ({ assigneeId: "agent1", scheduledDate: today, status: "TODO", ...over });
  const agent = { role: "AGENT", userId: "agent1" };

  it("an agent: their own task, today or tomorrow, not cancelled nor done", () => {
    expect(canRevealForTask(agent, task(), today)).toBe(true);
    expect(canRevealForTask(agent, task({ status: "IN_PROGRESS", scheduledDate: day("2025-11-19") }), today)).toBe(true);
    expect(canRevealForTask(agent, task({ scheduledDate: day("2025-11-20") }), today)).toBe(false);
    expect(canRevealForTask(agent, task({ scheduledDate: day("2025-11-17") }), today)).toBe(false);
    expect(canRevealForTask(agent, task({ assigneeId: "agent2" }), today)).toBe(false);
    expect(canRevealForTask(agent, task({ assigneeId: null }), today)).toBe(false);
    expect(canRevealForTask(agent, task({ status: "DONE" }), today)).toBe(false);
    expect(canRevealForTask(agent, task({ status: "CANCELLED" }), today)).toBe(false);
  });

  it("an associé: any task that isn't cancelled; other roles never", () => {
    const admin = { role: "ADMIN", userId: "a" };
    expect(canRevealForTask(admin, task({ assigneeId: null, scheduledDate: day("2025-12-09") }), today)).toBe(true);
    expect(canRevealForTask(admin, task({ status: "CANCELLED" }), today)).toBe(false);
    expect(canRevealForTask({ role: "OWNER", userId: "agent1" }, task(), today)).toBe(false);
    expect(canRevealForTask({ role: "GUEST", userId: "agent1" }, task(), today)).toBe(false);
  });
});
