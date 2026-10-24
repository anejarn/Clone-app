import type { Prisma } from "../generated/prisma/client";
import type { AutoMessageTrigger } from "../generated/prisma/enums";
import { stayTimes } from "../operations/schedule";
import { planKey, planStay, type PlanItem, type StayTiming, type TriggerSetting } from "./schedule";
import { TRIGGERS } from "./labels";

/**
 * The automatic messages of a stay, kept in sync with it (Lot 8). Called in the transaction of every booking write
 * (lib/operations/sync.ts syncBookingTasks: the site, the back-office, the iCal and e-mail imports), by the worker
 * before it sends (new templates, new times) and by the seed. Idempotent: one row per stay and trigger
 * (automatic_messages_booking_trigger_key).
 *
 * - a confirmed guest stay on a home gets one row per enabled trigger (the organization's template enabled, the
 *   home's automatic messages on and that trigger not turned off for it): SCHEDULED at its moment, or SKIPPED with
 *   the reason (lib/messaging/schedule.ts planStay: late bookings);
 * - new dates or times (planKey) re-plan the rows still to send — SCHEDULED ones, and CREATED ones whose message is
 *   still waiting to be sent by hand (that message is withdrawn: it is rendered again with the new dates when due);
 *   messages already sent stay as they are;
 * - a cancelled stay (or an owner block, an imported « Not available » block) cancels the rows still to send;
 *   a stay confirmed again is planned again;
 * - the confirmation is planned only for a booking written now (`backfill`: never, for the stays already there when
 *   the feature ships, or reseeded).
 */

type Tx = Prisma.TransactionClient;

export interface PlanResult {
  scheduled: number;
  skipped: number;
  cancelled: number;
  withdrawn: number;
}

/** Withdraws the message of a CREATED row when it was never sent (waiting « À envoyer »); false when it was sent. */
async function withdrawUnsent(tx: Tx, row: { messageId: string | null }): Promise<boolean> {
  if (!row.messageId) return true;
  const m = await tx.message.findUnique({ where: { id: row.messageId }, select: { deliveryStatus: true } });
  if (!m) return true;
  if (m.deliveryStatus !== "MANUAL") return false;
  await tx.message.delete({ where: { id: row.messageId } });
  return true;
}

export async function syncBookingAutoMessages(tx: Tx, bookingId: string, opts: { now?: Date; backfill?: boolean } = {}): Promise<PlanResult> {
  const now = opts.now ?? new Date();
  const result: PlanResult = { scheduled: 0, skipped: 0, cancelled: 0, withdrawn: 0 };
  const b = await tx.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      organizationId: true,
      listingId: true,
      source: true,
      status: true,
      channelBlock: true,
      checkIn: true,
      checkOut: true,
      createdAt: true,
      organization: { select: { checkInMinutes: true, checkOutMinutes: true } },
      listing: { select: { category: true, checkInMinutes: true, checkOutMinutes: true, autoMessagesEnabled: true, autoMessagesOff: true, place: { select: { timezone: true } } } },
      autoMessages: { select: { id: true, trigger: true, status: true, planKey: true, messageId: true, skippedReason: true } },
    },
  });
  if (!b) return result;
  const rows = b.autoMessages;
  const eligible = b.status === "CONFIRMED" && b.source !== "OWNER" && !b.channelBlock && b.listing.category === "HOME";

  if (!eligible) {
    for (const r of rows) {
      if (r.status !== "SCHEDULED" && r.status !== "CREATED") continue;
      if (r.status === "CREATED") {
        if (!(await withdrawUnsent(tx, r))) continue;
        if (r.messageId) result.withdrawn += 1;
      }
      await tx.autoMessage.update({ where: { id: r.id }, data: { status: "CANCELLED", messageId: null, skippedReason: null } });
      result.cancelled += 1;
    }
    return result;
  }

  const templates = await tx.messageTemplate.findMany({ where: { organizationId: b.organizationId, trigger: { not: null } }, select: { trigger: true, enabled: true, sendAtMinutes: true } });
  const settings: TriggerSetting[] = templates
    .filter((t) => t.trigger && t.enabled && b.listing.autoMessagesEnabled && !b.listing.autoMessagesOff.includes(t.trigger))
    .map((t) => ({ trigger: t.trigger!, sendAtMinutes: t.sendAtMinutes }));
  const times = stayTimes(b.organization, b.listing);
  const timing: StayTiming = { checkIn: b.checkIn, checkOut: b.checkOut, bookedAt: b.createdAt, ...times, timeZone: b.listing.place.timezone };
  const hasConfirmation = rows.some((r) => r.trigger === "BOOKING_CONFIRMED");
  const plan = new Map<AutoMessageTrigger, PlanItem>(planStay(timing, settings, now, { withConfirmation: !opts.backfill && !hasConfirmation }).map((p) => [p.trigger, p]));
  const keyOf = (s: TriggerSetting) => (s.trigger === "BOOKING_CONFIRMED" ? "confirmed" : planKey(timing, s));
  const fields = (p: PlanItem, key: string) =>
    p.skip
      ? { status: "SKIPPED" as const, skippedReason: opts.backfill && p.trigger === "BOOKING_CONFIRMED" ? "BACKFILL" : p.skip, scheduledAt: p.scheduledAt, planKey: key, messageId: null, missing: [] }
      : { status: "SCHEDULED" as const, skippedReason: null, scheduledAt: p.scheduledAt, planKey: key, messageId: null, missing: [] };

  for (const trigger of TRIGGERS) {
    const setting = settings.find((s) => s.trigger === trigger);
    const p = plan.get(trigger);
    const row = rows.find((r) => r.trigger === trigger);
    if (!row) {
      if (!setting || !p) continue;
      // The confirmation of a booking that already had its chance (re-plan, backfill): recorded as skipped once.
      const data = fields(p, keyOf(setting));
      await tx.autoMessage.create({ data: { organizationId: b.organizationId, bookingId: b.id, listingId: b.listingId, trigger, ...data } });
      if (data.status === "SCHEDULED") result.scheduled += 1;
      else result.skipped += 1;
      continue;
    }
    if (!setting || !p) {
      // Turned off since (template, home): what is still planned won't go.
      if (row.status === "SCHEDULED") {
        await tx.autoMessage.update({ where: { id: row.id }, data: { status: "SKIPPED", skippedReason: "DISABLED" } });
        result.skipped += 1;
      }
      continue;
    }
    const key = keyOf(setting);
    const reopened = row.status === "CANCELLED" || (row.status === "SKIPPED" && row.skippedReason === "DISABLED");
    if (row.planKey === key && !reopened) continue;
    if (row.status === "CREATED") {
      // Already sent: it stays. Waiting to be sent by hand: withdrawn and planned again with the new dates.
      if (!(await withdrawUnsent(tx, row))) {
        await tx.autoMessage.update({ where: { id: row.id }, data: { planKey: key } });
        continue;
      }
      result.withdrawn += 1;
    }
    // A confirmation planned again never goes a second time.
    const item: PlanItem = trigger === "BOOKING_CONFIRMED" && row.status !== "SCHEDULED" ? { trigger, skip: "LATE", scheduledAt: row.status === "CANCELLED" ? now : b.createdAt } : p;
    const data = fields(item, key);
    await tx.autoMessage.update({ where: { id: row.id }, data });
    if (data.status === "SCHEDULED") result.scheduled += 1;
    else result.skipped += 1;
  }
  return result;
}
