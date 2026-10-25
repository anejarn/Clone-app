import type { Prisma } from "../generated/prisma/client";
import type { ServiceRequestStatus, StayAdjustment } from "../generated/prisma/enums";
import { CHECKIN_MINUTES, localInstant, MIN_PREP_MINUTES, type StayTimes } from "../operations/schedule";

/**
 * What a confirmed early check-in or late check-out changes (Lot 9b):
 * - the stay's times (adjustedTimes, pure): the guide shows the codes and Wi-Fi from the earlier arrival and until the
 *   later departure, and the guest's requests stay open until then;
 * - the field tasks (applyStayAdjustment, in the confirmation's transaction): the welcome (CHECKIN) starts at the new
 *   arrival and the preparation of the day (the previous guest's cleaning, the linen) must end by then; the departure's
 *   cleaning starts at the new departure time. Only tasks still « à faire » are moved (an agent's task in progress or
 *   done stays as it is), each audited as task.rescheduled.
 */

type Tx = Prisma.TransactionClient;
const MINUTE = 60_000;

export const CONFIRMED_ADJUSTMENT: readonly ServiceRequestStatus[] = ["CONFIRMED", "DONE"];

export function adjustedTimes(times: StayTimes, confirmed: readonly { stayAdjustment: StayAdjustment | null; startMinutes: number }[]): StayTimes {
  let { checkInMinutes, checkOutMinutes } = times;
  for (const r of confirmed) {
    if (r.stayAdjustment === "EARLY_CHECKIN") checkInMinutes = Math.min(checkInMinutes, r.startMinutes);
    if (r.stayAdjustment === "LATE_CHECKOUT") checkOutMinutes = Math.max(checkOutMinutes, r.startMinutes);
  }
  return { checkInMinutes, checkOutMinutes };
}

export interface MovedTask {
  id: string;
  from: { startsAt: string; endsAt: string };
  to: { startsAt: string; endsAt: string };
}

/** Moves the « à faire » tasks around a confirmed adjustment. Returns what moved (the caller audits). */
export async function applyStayAdjustment(tx: Tx, request: { organizationId: string; bookingId: string; stayAdjustment: StayAdjustment; serviceDate: Date; startMinutes: number; timeZone: string }): Promise<MovedTask[]> {
  const at = localInstant(request.serviceDate, request.startMinutes, request.timeZone);
  const b = await tx.booking.findUniqueOrThrow({ where: { id: request.bookingId }, select: { listingId: true } });
  const moved: MovedTask[] = [];
  const move = async (t: { id: string; startsAt: Date; endsAt: Date }, startsAt: Date, endsAt: Date) => {
    if (endsAt.getTime() <= startsAt.getTime()) return;
    if (startsAt.getTime() === t.startsAt.getTime() && endsAt.getTime() === t.endsAt.getTime()) return;
    await tx.task.update({ where: { id: t.id }, data: { startsAt, endsAt } });
    moved.push({ id: t.id, from: { startsAt: t.startsAt.toISOString(), endsAt: t.endsAt.toISOString() }, to: { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() } });
  };
  const tasks = await tx.task.findMany({
    where: { organizationId: request.organizationId, listingId: b.listingId, scheduledDate: request.serviceDate, status: "TODO" },
    select: { id: true, bookingId: true, type: true, startsAt: true, endsAt: true },
  });
  if (request.stayAdjustment === "EARLY_CHECKIN") {
    for (const t of tasks) {
      if (t.type === "CHECKIN" && t.bookingId === request.bookingId) await move(t, at, new Date(at.getTime() + CHECKIN_MINUTES * MINUTE));
      // The day's preparation (this stay's linen, the previous guest's cleaning) ends by the new arrival.
      else if ((t.type === "LINEN" && t.bookingId === request.bookingId) || (t.type === "CLEANING" && t.bookingId !== request.bookingId)) {
        if (t.endsAt.getTime() > at.getTime()) await move(t, new Date(Math.min(t.startsAt.getTime(), at.getTime() - MIN_PREP_MINUTES * MINUTE)), at);
      }
    }
  } else {
    for (const t of tasks) {
      if (t.type === "CLEANING" && t.bookingId === request.bookingId && t.startsAt.getTime() < at.getTime()) {
        await move(t, at, new Date(Math.max(t.endsAt.getTime(), at.getTime() + MIN_PREP_MINUTES * MINUTE)));
      }
    }
  }
  return moved;
}
