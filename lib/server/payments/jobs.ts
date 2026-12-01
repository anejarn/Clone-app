import "server-only";
import { todayInTimeZone } from "@/lib/dates";
import { amountDueNow, paidNet, reminderDue } from "@/lib/payments/amounts";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { syncPaymentFinance } from "@/lib/finance/post";
import { toISODate } from "@/lib/search/params";
import { db } from "../db";
import { runInOrganization } from "../db-scope";
import { finalizeBookingPayment } from "./callback";
import { sendBalanceReminder } from "./notify";
import { paymentSettings } from "./settings";

/**
 * V2-1, the worker's payment job (every 10 minutes, lib/server/jobs/worker.ts), idempotent:
 * - checkouts nobody finished within PaymentSettings.checkoutMinutes become EXPIRED (a late success is still honoured);
 * - a succeeded payment whose booking wasn't created (process stopped between the callback and the booking) is
 *   finalized now;
 * - the journal is re-synced for the payments that changed in the last two days (automatic reconciliation: posts only
 *   differences, normally none);
 * - the balance link is e-mailed to guests whose balance comes due (PaymentSettings.balanceReminderDays before the due
 *   day, and again on the due day), when online payment is still on.
 */
export async function runPayments(now = new Date()): Promise<{ expired: number; finalized: number; synced: number; reminders: number }> {
  const expired = (await db.payment.updateMany({ where: { status: "PENDING", expiresAt: { lt: now } }, data: { status: "EXPIRED", endedAt: now } })).count;

  let finalized = 0;
  const stuck = await db.payment.findMany({ where: { purpose: "BOOKING", status: "SUCCEEDED", bookingId: null, anomaly: null, paidAt: { lt: new Date(now.getTime() - 60_000) } }, select: { id: true, organizationId: true }, take: 50 });
  for (const p of stuck) {
    const r = await runInOrganization(p.organizationId, () => finalizeBookingPayment(p.organizationId, p.id));
    if (r.bookingId || r.refunded) finalized += 1;
  }

  let synced = 0;
  const recent = await db.payment.findMany({ where: { updatedAt: { gte: new Date(now.getTime() - 2 * 86_400_000) }, status: "SUCCEEDED" }, select: { id: true }, take: 500 });
  for (const p of recent) synced += await db.$transaction((tx) => syncPaymentFinance(tx, p.id));

  let reminders = 0;
  const today = toISODate(todayInTimeZone(MARRAKECH_TIMEZONE, now.getTime()));
  const plans = await db.bookingPaymentPlan.findMany({
    where: { mode: "DEPOSIT", balanceDueOn: { not: null }, booking: { status: "CONFIRMED", checkIn: { gte: new Date(`${today}T00:00:00Z`) } } },
    select: { bookingId: true, organizationId: true, mode: true, totalCents: true, depositCents: true, balanceDueOn: true, balanceReminderAt: true, booking: { select: { payments: { select: { status: true, amountCents: true, refundedCents: true } } } } },
    take: 500,
  });
  const settingsBy = new Map<string, Awaited<ReturnType<typeof paymentSettings>>>();
  for (const p of plans) {
    const s = settingsBy.get(p.organizationId) ?? (await paymentSettings(p.organizationId));
    settingsBy.set(p.organizationId, s);
    if (!s.enabled) continue;
    const dueOn = toISODate(p.balanceDueOn!);
    const paid = paidNet(p.booking.payments);
    if (paid <= 0) continue; // nothing paid yet: no balance reminder (the deposit is asked by the tunnel)
    const due = amountDueNow({ mode: p.mode, totalCents: p.totalCents, depositCents: p.depositCents, balanceDueOn: dueOn }, paid, today);
    if (!due) continue;
    const last = p.balanceReminderAt ? toISODate(todayInTimeZone(MARRAKECH_TIMEZONE, p.balanceReminderAt.getTime())) : null;
    if (!reminderDue(dueOn, today, s.balanceReminderDays, last)) continue;
    await db.bookingPaymentPlan.update({ where: { bookingId: p.bookingId }, data: { balanceReminderAt: now } });
    if (await sendBalanceReminder(p.organizationId, p.bookingId, due.amountCents, p.balanceDueOn!)) reminders += 1;
  }
  return { expired, finalized, synced, reminders };
}
