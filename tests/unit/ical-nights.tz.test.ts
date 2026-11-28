import { describe, expect, it } from "vitest";
import { isoDay } from "@/lib/admin/calendar";
import { parseIcalDate, type IcalDate } from "@/lib/channels/ical/parse";
import { eventNights } from "@/lib/channels/nights";

/**
 * iCal times → nights at the home, in Africa/Casablanca (lib/channels/nights.ts), the same whatever the machine's zone
 * (this file also runs under UTC+14 and UTC−8). Morocco is UTC+1 except during Ramadan (UTC+0: 2026: 15 Feb → 22 Mar; UTC+0 for good since 20/09/2026).
 */

const d = (v: string, params: Record<string, string> = {}) => parseIcalDate(v, params)!;
const n = (start: IcalDate, end: IcalDate | null, durationMs: number | null = null, durationDays: number | null = null) => {
  const r = eventNights({ start, end, durationMs, durationDays });
  return r.ok ? `${isoDay(r.nights.checkIn)}→${isoDay(r.nights.checkOut)}` : r.reason;
};

describe("event nights in Marrakech", () => {
  it("all-day dates: DTEND exclusive", () => {
    expect(n(d("20260113"), d("20260116"))).toBe("2026-01-13→2026-01-16");
  });

  it("missing DTEND: one night for a date, the start's night for a date-time", () => {
    expect(n(d("20260113"), null)).toBe("2026-01-13→2026-01-14");
    expect(n(d("20260113T150000Z"), null)).toBe("2026-01-13→2026-01-14");
  });

  it("DURATION: calendar days for a date, an instant for a date-time", () => {
    expect(n(d("20260113"), null, 3 * 86_400_000, 3)).toBe("2026-01-13→2026-01-16");
    expect(n(d("20260113T150000Z"), null, 68 * 3_600_000, 2)).toBe("2026-01-13→2026-01-16");
  });

  it("UTC date-times around midnight, outside Ramadan (UTC+1) and during it (UTC+0)", () => {
    // 23:30 UTC = 00:30 the next day in Marrakech in January…
    expect(n(d("20260118T233000Z"), d("20260120T100000Z"))).toBe("2026-01-19→2026-01-20");
    // …but 23:30 the same day during Ramadan 2026.
    expect(n(d("20260228T233000Z"), d("20260302T100000Z"))).toBe("2026-02-28→2026-03-02");
    // A departure at 23:30 UTC on the last Ramadan days stays that day; after the switch back it's the next day.
    expect(n(d("20260309T150000Z"), d("20260311T233000Z"))).toBe("2026-03-09→2026-03-11");
    expect(n(d("20260409T150000Z"), d("20260411T233000Z"))).toBe("2026-04-09→2026-04-12");
  });

  it("TZID feeds: the instant in their zone, then the date in Marrakech", () => {
    // 02:00 in Paris (UTC+1 in January) = 01:00 UTC = 02:00 in Marrakech: same date.
    expect(n(d("20260118T020000", { TZID: "Europe/Paris" }), d("20260120T110000", { TZID: "Europe/Paris" }))).toBe("2026-01-18→2026-01-20");
    // 00:30 in Paris in summer (UTC+2) = 22:30 UTC = 23:30 in Marrakech (UTC+1): the day before.
    expect(n(d("20260718T003000", { TZID: "Europe/Paris" }), d("20260720T110000", { TZID: "Europe/Paris" }))).toBe("2026-07-17→2026-07-20");
    // 06:00 in Shanghai (UTC+8) = 22:00 UTC the day before; during Ramadan that's 22:00 in Marrakech.
    expect(n(d("20260223T060000", { TZID: "Asia/Shanghai" }), d("20260225T060000", { TZID: "Asia/Shanghai" }))).toBe("2026-02-22→2026-02-24");
    // A TZID that already is Marrakech.
    expect(n(d("20260228T003000", { TZID: "Africa/Casablanca" }), d("20260302T110000", { TZID: "Africa/Casablanca" }))).toBe("2026-02-28→2026-03-02");
  });

  it("floating times are the home's wall clock", () => {
    expect(n(d("20260228T233000"), d("20260302T110000"))).toBe("2026-02-28→2026-03-02");
    expect(n(d("20260728T003000"), d("20260730T110000"))).toBe("2026-07-28→2026-07-30");
  });

  it("an event of a few hours takes its night; one ending before it starts is refused", () => {
    expect(n(d("20260118T100000Z"), d("20260118T180000Z"))).toBe("2026-01-18→2026-01-19");
    expect(n(d("20260113"), d("20260113"))).toBe("2026-01-13→2026-01-14");
    expect(n(d("20260118T180000Z"), d("20260118T100000Z"))).toBe("END_BEFORE_START");
    expect(n(d("20260118"), d("20260116"))).toBe("END_BEFORE_START");
  });
});
