/**
 * Services aux résidents (V2-6): the slots an organization offers for gas deliveries and home cleanings
 * (organizations.residentSlots: [{ start, end }] in minutes after local midnight), and the booking rules — the notice
 * a booking needs, the delay before which a resident may still cancel online. Pure; times are Marrakech local time
 * (Africa/Casablanca), days are yyyy-MM-dd.
 */

export interface Slot {
  start: number;
  end: number;
}

export const MAX_SLOTS = 8;

/** Valid slots (sorted, each inside the day, ending after it starts, not overlapping), else null. */
export function readSlots(v: unknown): Slot[] | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_SLOTS) return null;
  const slots: Slot[] = [];
  for (const x of v) {
    const s = x as Partial<Slot>;
    if (!Number.isSafeInteger(s?.start) || !Number.isSafeInteger(s?.end)) return null;
    if (s.start! < 0 || s.end! > 1440 || s.end! <= s.start!) return null;
    slots.push({ start: s.start!, end: s.end! });
  }
  slots.sort((a, b) => a.start - b.start);
  for (let i = 1; i < slots.length; i++) if (slots[i].start < slots[i - 1].end) return null;
  return slots;
}

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** « 09:00–12:00 ». */
export function slotText(s: Slot): string {
  return `${hhmm(s.start)}–${hhmm(s.end)}`;
}

/** « 09:00-12:00, 14:00-18:00 » (the settings form) → slots, else null. */
export function parseSlots(text: unknown): Slot[] | null {
  if (typeof text !== "string") return null;
  const parts = text.split(/[,;\n]+/).map((p) => p.trim()).filter(Boolean);
  const out: { start: number; end: number }[] = [];
  for (const p of parts) {
    const m = /^(\d{1,2})[:h](\d{2})\s*[-–]\s*(\d{1,2})[:h](\d{2})$/.exec(p);
    if (!m) return null;
    const [h1, m1, h2, m2] = m.slice(1).map(Number);
    if (h1 > 23 || m1 > 59 || h2 > 24 || m2 > 59 || (h2 === 24 && m2 > 0)) return null;
    out.push({ start: h1 * 60 + m1, end: h2 * 60 + m2 });
  }
  return readSlots(out);
}

/** The slots as typed in the settings form. */
export function slotsText(slots: readonly Slot[]): string {
  return slots.map((s) => `${hhmm(s.start)}-${hhmm(s.end)}`).join(", ");
}

/**
 * Minutes from `now` (an instant) to the local day `day` at `minutes`, Marrakech time. Morocco keeps UTC+1 all year
 * except during Ramadan (UTC+0): the offset of that day is read from Intl, not assumed.
 */
export function minutesUntil(day: string, minutes: number, now: Date, timeZone = "Africa/Casablanca"): number {
  const startUtc = Date.parse(`${day}T00:00:00Z`) + minutes * 60_000;
  // The zone's offset at that moment (approximately: at the same UTC instant), in minutes.
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(startUtc)).map((p) => [p.type, p.value]));
  const local = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
  const offset = (local - startUtc) / 60_000;
  return Math.floor((startUtc - offset * 60_000 - now.getTime()) / 60_000);
}

/** A booking of `day` at `minutes` respects the notice (leadHours); also refuses the past. */
export function respectsLead(day: string, minutes: number, leadHours: number, now: Date): boolean {
  return minutesUntil(day, minutes, now) >= leadHours * 60;
}

/** A resident may cancel online until `noticeHours` before the start; later, only the team can. */
export function residentMayCancel(day: string | null, minutes: number | null, noticeHours: number, now: Date): boolean {
  if (day === null || minutes === null) return true;
  return minutesUntil(day, minutes, now) >= noticeHours * 60;
}

/** The day a booking may be made for at the latest: 180 days ahead. */
export const MAX_DAYS_AHEAD = 180;
