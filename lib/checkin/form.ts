import { parseTimeOfDay } from "@/lib/operations/schedule";

/**
 * The online check-in's own rules (Lot 9a), pure: the estimated arrival time and the number of fiches against the
 * booking. Each traveller's fields are validated by the Lot 5 fiche (lib/declarations/traveler-form.ts), the
 * signature by ./signature.ts.
 *
 * Counts, as Lot 5 counts a stay complete: at least one adult fiche and as many adult fiches as adults booked; never
 * more fiches than guests booked (adults + children + infants), whoever typed them (the guest or the team). Minors are
 * linked to an adult of the stay and need no document. Every adult the guest records needs a photo of their document.
 */

export type ArrivalParse = { ok: true; minutes: number } | { ok: false; code: "arrivalTime" };

/** "18:30" → 1110. Required. */
export function parseArrivalTime(raw: string | null | undefined): ArrivalParse {
  const minutes = parseTimeOfDay(raw);
  return minutes === null ? { ok: false, code: "arrivalTime" } : { ok: true, minutes };
}

export interface BookedGuests {
  adults: number;
  children: number;
  infants: number;
}

export interface RecordedFiche {
  isMinor: boolean;
  /** Fiches the guest typed online need a document photo when adult. */
  submittedOnline: boolean;
  documents: number;
}

export type CountProblem = "noTraveler" | "missingAdults" | "tooMany" | "missingDocument";

export interface CheckinCounts {
  /** Guests booked (adults + children + infants). */
  expected: number;
  adultsExpected: number;
  recorded: number;
  adultsRecorded: number;
  /** One more fiche may be added. */
  canAdd: boolean;
  problems: CountProblem[];
}

export function checkinCounts(booked: BookedGuests, fiches: readonly RecordedFiche[]): CheckinCounts {
  const expected = Math.max(1, booked.adults + booked.children + booked.infants);
  const adultsExpected = Math.max(1, booked.adults);
  const adultsRecorded = fiches.filter((f) => !f.isMinor).length;
  const problems: CountProblem[] = [];
  if (fiches.length === 0) problems.push("noTraveler");
  else if (adultsRecorded < adultsExpected) problems.push("missingAdults");
  if (fiches.length > expected) problems.push("tooMany");
  if (fiches.some((f) => f.submittedOnline && !f.isMinor && f.documents === 0)) problems.push("missingDocument");
  return { expected, adultsExpected, recorded: fiches.length, adultsRecorded, canAdd: fiches.length < expected, problems };
}
