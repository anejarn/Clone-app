/**
 * The « ménage en retard » alert of the dashboard (Lot 8b), pure. A cleaning is late when its window is over
 * (endsAt before now) and it is still à faire or en cours. What makes it urgent is the next arrival in that home: the
 * first confirmed stay or owner arrival on or after the cleaning's day (platform « Not available » blocks bring
 * nobody). « Imminent » = that arrival is today or tomorrow (Marrakech dates), or already past while the home is still
 * not cleaned.
 */

export interface LateCleaningInput {
  id: string;
  listingId: string;
  /** yyyy-MM-dd, the cleaning's local day. */
  scheduledDate: string;
}

export interface ArrivalInput {
  listingId: string;
  /** yyyy-MM-dd. */
  checkIn: string;
}

export interface LateCleaningArrival {
  taskId: string;
  /** The next arrival (yyyy-MM-dd) in the home on or after the cleaning's day, or null. */
  nextArrival: string | null;
  imminent: boolean;
}

export function nextArrivals(tasks: readonly LateCleaningInput[], arrivals: readonly ArrivalInput[], today: string): LateCleaningArrival[] {
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  return tasks.map((t) => {
    let next: string | null = null;
    for (const a of arrivals) if (a.listingId === t.listingId && a.checkIn >= t.scheduledDate && (next === null || a.checkIn < next)) next = a.checkIn;
    return { taskId: t.id, nextArrival: next, imminent: next !== null && next <= tomorrow };
  });
}
