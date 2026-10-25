import { localInstant } from "@/lib/operations/schedule";

/**
 * When a guest may fill in their online check-in (Lot 9a), pure: from the moment the stay has a guide link (the
 * booking is confirmed; the J-3 automatic message carries the link) until the end of the arrival day, in the home's
 * time zone (Africa/Casablanca, computed with the runtime's rules like lib/guide/window.ts). Once the team has
 * validated the check-in, or the stay is cancelled, nothing changes from the guest's side any more.
 */

export type CheckinPhase = "OPEN" | "CLOSED" | "VALIDATED";

/** The instant the guest's form closes: midnight at the end of the arrival day (local time). */
export function checkinClosesAt(checkIn: Date, timeZone: string): Date {
  return localInstant(new Date(checkIn.getTime() + 86_400_000), 0, timeZone);
}

export function checkinPhase(input: { validated: boolean; cancelled: boolean; closesAt: Date; now: Date | number }): CheckinPhase {
  if (input.validated) return "VALIDATED";
  const t = typeof input.now === "number" ? input.now : input.now.getTime();
  if (input.cancelled || t >= input.closesAt.getTime()) return "CLOSED";
  return "OPEN";
}
