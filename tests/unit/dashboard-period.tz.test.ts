import { describe, expect, it } from "vitest";
import { nextArrivals } from "@/lib/dashboard/alerts";
import { addDays, daysBetween, isIsoDay, MAX_PERIOD_DAYS, periodText, resolvePeriod } from "@/lib/dashboard/period";
import { todayInTimeZone } from "@/lib/dates";

/** The dashboard's periods (Lot 8b), from « today » in Marrakech: the same in any machine time zone (*.tz.test.ts). */

describe("periods", () => {
  const today = "2026-10-24";

  it("this month (default, and for anything unknown): every night of the month, the future ones included", () => {
    for (const q of [{}, { periode: "mois" }, { periode: "nimporte" }, { periode: ["mois", "annee"] }]) {
      expect(resolvePeriod(q, today)).toEqual({ key: "mois", from: "2026-10-01", to: "2026-10-31", end: "2026-11-01", days: 31, error: null });
    }
  });

  it("last month, also across a year and in February", () => {
    expect(resolvePeriod({ periode: "mois-precedent" }, today)).toMatchObject({ from: "2026-09-01", to: "2026-09-30", end: "2026-10-01", days: 30 });
    expect(resolvePeriod({ periode: "mois-precedent" }, "2027-01-05")).toMatchObject({ from: "2026-12-01", to: "2026-12-31", days: 31 });
    expect(resolvePeriod({ periode: "mois-precedent" }, "2028-03-31")).toMatchObject({ from: "2028-02-01", to: "2028-02-29", days: 29 });
  });

  it("last 30 days: the 30 nights ending tonight", () => {
    expect(resolvePeriod({ periode: "30-jours" }, today)).toMatchObject({ from: "2026-09-25", to: "2026-10-24", end: "2026-10-25", days: 30 });
  });

  it("year to date: 1 January to tonight", () => {
    expect(resolvePeriod({ periode: "annee" }, today)).toMatchObject({ from: "2026-01-01", to: "2026-10-24", days: 297 });
    expect(resolvePeriod({ periode: "annee" }, "2027-01-01")).toMatchObject({ from: "2027-01-01", to: "2027-01-01", days: 1 });
  });

  it("custom dates, both included; invalid ones fall back to this month with a message", () => {
    expect(resolvePeriod({ periode: "personnalisee", du: "2026-10-30", au: "2026-11-02" }, today)).toEqual({ key: "personnalisee", from: "2026-10-30", to: "2026-11-02", end: "2026-11-03", days: 4, error: null });
    expect(resolvePeriod({ periode: "personnalisee", du: "2026-11-02", au: "2026-11-02" }, today)).toMatchObject({ days: 1, error: null });
    const bad = [
      { du: "2026-02-30", au: "2026-03-02" },
      { du: "", au: "2026-03-02" },
      { du: "02/03/2026", au: "2026-03-05" },
      { du: "2026-11-05", au: "2026-11-01" },
      { du: "2024-01-01", au: "2026-10-01" },
    ];
    for (const q of bad) {
      const p = resolvePeriod({ periode: "personnalisee", ...q }, today);
      expect(p).toMatchObject({ key: "mois", from: "2026-10-01", to: "2026-10-31" });
      expect(p.error).toBeTruthy();
    }
    expect(resolvePeriod({ periode: "personnalisee", du: "2025-01-01", au: addDays("2025-01-01", MAX_PERIOD_DAYS - 1) }, today).error).toBeNull();
  });

  it("refuses a malformed today", () => {
    expect(() => resolvePeriod({}, "24/10/2026")).toThrow(RangeError);
  });

  it("helpers: real dates, nights between, French text JJ/MM/AAAA", () => {
    expect(isIsoDay("2028-02-29")).toBe(true);
    expect(isIsoDay("2026-02-29")).toBe(false);
    expect(isIsoDay(20261024)).toBe(false);
    expect(daysBetween("2026-10-01", "2026-10-31")).toBe(31);
    expect(daysBetween("2026-10-05", "2026-10-01")).toBe(0);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(periodText({ from: "2026-10-01", to: "2026-10-31" })).toBe("du 01/10/2026 au 31/10/2026");
    expect(periodText({ from: "2026-10-01", to: "2026-10-01" })).toBe("le 01/10/2026");
  });

  it("« today » is Marrakech's date, whatever the machine's zone: 23:30 UTC on 31/08/2026 was already 01/09 there", () => {
    // Morocco was UTC+1 outside Ramadan until 20/09/2026 (UTC+0 for good since).
    const now = Date.UTC(2026, 7, 31, 23, 30);
    const local = todayInTimeZone("Africa/Casablanca", now).toISOString().slice(0, 10);
    expect(local).toBe("2026-09-01");
    expect(resolvePeriod({}, local)).toMatchObject({ from: "2026-09-01", to: "2026-09-30" });
    expect(todayInTimeZone("Africa/Casablanca", Date.UTC(2026, 9, 31, 23, 30)).toISOString().slice(0, 10)).toBe("2026-10-31");
  });
});

describe("late cleanings: next arrival", () => {
  const today = "2026-10-24";
  const tasks = [
    { id: "t1", listingId: "A", scheduledDate: "2026-10-23" },
    { id: "t2", listingId: "B", scheduledDate: "2026-10-22" },
    { id: "t3", listingId: "C", scheduledDate: "2026-10-24" },
    { id: "t4", listingId: "D", scheduledDate: "2026-10-20" },
  ];
  const arrivals = [
    { listingId: "A", checkIn: "2026-10-30" },
    { listingId: "A", checkIn: "2026-10-25" },
    { listingId: "A", checkIn: "2026-10-10" }, // before the cleaning: not the next one
    { listingId: "B", checkIn: "2026-11-15" },
    { listingId: "D", checkIn: "2026-10-22" }, // already arrived in a home still not cleaned
  ];

  it("the first arrival on or after the cleaning's day; imminent = today or tomorrow, or already past", () => {
    expect(nextArrivals(tasks, arrivals, today)).toEqual([
      { taskId: "t1", nextArrival: "2026-10-25", imminent: true },
      { taskId: "t2", nextArrival: "2026-11-15", imminent: false },
      { taskId: "t3", nextArrival: null, imminent: false },
      { taskId: "t4", nextArrival: "2026-10-22", imminent: true },
    ]);
  });
});
