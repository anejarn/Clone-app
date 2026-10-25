import type { Prisma } from "../generated/prisma/client";
import type { StayAdjustment } from "../generated/prisma/enums";
import type { GuestLocale } from "../i18n/locales";
import { pickLocalized } from "../i18n/localized";
import { localInstant, stayTimes, type StayTimes } from "../operations/schedule";
import { stayAdjustmentFeasibility, type AskedAdjustment, type Feasibility, type FeasibilityInput } from "./feasibility";
import type { ProposedService } from "./message";
import type { UpsellTrigger } from "./moments";

/**
 * The services to propose to a stay at a moment (Lot 9b), inside the caller's transaction (the worker making an
 * automatic message, the guide, a guest's request; no server-only: the seed uses it too). Rules:
 * - a confirmed guest stay (no owner block, no platform « Not available » block) of a home whose proposals are on
 *   (Listing.upsellEnabled), the organization's setting of that moment on;
 * - the moment's services, in the order chosen, active and of the stay's organization (a service of another
 *   organization in the setting is ignored), not already asked by this stay (unless cancelled or refused);
 * - an early check-in / late check-out only when the cleaning schedule allows it (lib/upsell/feasibility.ts) and its
 *   time is still at least the service's lead time away; any other service only while the stay lets it be asked with
 *   its lead time (before the departure).
 */

type Tx = Prisma.TransactionClient;

const ACTIVE_REQUEST = { notIn: ["CANCELLED" as const, "REFUSED" as const] };

const stayBookingSelect = {
  id: true,
  organizationId: true,
  listingId: true,
  status: true,
  source: true,
  channelBlock: true,
  checkIn: true,
  checkOut: true,
  organization: { select: { checkInMinutes: true, checkOutMinutes: true, upsellPrepMinutes: true } },
  listing: { select: { upsellEnabled: true, checkInMinutes: true, checkOutMinutes: true, place: { select: { timezone: true } } } },
} satisfies Prisma.BookingSelect;

type StayBooking = Prisma.BookingGetPayload<{ select: typeof stayBookingSelect }>;

/** The minutes an asked adjustment moves the time by, from the request's local time. */
function askedOf(r: { bookingId: string; stayAdjustment: StayAdjustment | null; startMinutes: number }, times: StayTimes): AskedAdjustment | null {
  if (!r.stayAdjustment) return null;
  const minutes = r.stayAdjustment === "EARLY_CHECKIN" ? times.checkInMinutes - r.startMinutes : r.startMinutes - times.checkOutMinutes;
  return minutes > 0 ? { bookingId: r.bookingId, kind: r.stayAdjustment, minutes } : null;
}

/** Everything lib/upsell/feasibility.ts needs about a stay's home: its neighbours, tasks and adjustments asked. */
export async function feasibilityInput(tx: Tx, b: Pick<StayBooking, "id" | "organizationId" | "listingId" | "checkIn" | "checkOut" | "organization" | "listing">): Promise<FeasibilityInput> {
  const times = stayTimes(b.organization, b.listing);
  const [neighbours, tasks] = await Promise.all([
    tx.booking.findMany({
      where: { organizationId: b.organizationId, listingId: b.listingId, status: "CONFIRMED", id: { not: b.id }, OR: [{ checkOut: b.checkIn }, { checkIn: b.checkOut }] },
      select: { id: true, checkIn: true, checkOut: true },
    }),
    tx.task.findMany({
      where: { organizationId: b.organizationId, listingId: b.listingId, type: { in: ["CLEANING", "LINEN"] }, status: { not: "CANCELLED" }, scheduledDate: { gte: new Date(b.checkIn.getTime() - 14 * 86_400_000), lte: b.checkOut } },
      select: { bookingId: true, type: true, scheduledDate: true, startsAt: true, status: true },
    }),
  ]);
  const ids = [b.id, ...neighbours.map((n) => n.id)];
  const requests = await tx.serviceRequest.findMany({
    where: { organizationId: b.organizationId, bookingId: { in: ids }, stayAdjustment: { not: null }, status: ACTIVE_REQUEST },
    select: { bookingId: true, stayAdjustment: true, startMinutes: true },
  });
  return {
    stay: { id: b.id, checkIn: b.checkIn, checkOut: b.checkOut },
    times,
    timeZone: b.listing.place.timezone,
    prepMinutes: b.organization.upsellPrepMinutes,
    neighbours: neighbours.map((n) => ({ bookingId: n.id, checkIn: n.checkIn, checkOut: n.checkOut, times })),
    tasks: tasks.map((t) => ({ bookingId: t.bookingId, type: t.type as "CLEANING" | "LINEN", scheduledDate: t.scheduledDate, startsAt: t.startsAt, status: t.status })),
    asked: requests.map((r) => askedOf(r, times)).filter((x): x is AskedAdjustment => !!x),
  };
}

/** Whether an early check-in / late check-out of `minutes` fits the stay's schedule now. */
export async function stayAdjustmentCheck(tx: Tx, bookingId: string, kind: StayAdjustment, minutes: number): Promise<Feasibility> {
  const b = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: stayBookingSelect });
  return stayAdjustmentFeasibility(kind, await feasibilityInput(tx, b), minutes);
}

export interface StayProposals {
  services: ProposedService[];
}

const serviceSelect = { id: true, title: true, pricingModel: true, salePriceCents: true, leadTimeHours: true, stayAdjustment: true, stayAdjustMinutes: true } satisfies Prisma.ServiceSelect;

/**
 * What a stay may be offered among `serviceIds` (in that order) at `now`: the rules above, without the moment's
 * setting (the caller passes the services). Titles in `locale`.
 */
export async function proposableServices(tx: Tx, bookingId: string, serviceIds: readonly string[], opts: { now: Date; locale: GuestLocale }): Promise<ProposedService[]> {
  if (!serviceIds.length) return [];
  const b = await tx.booking.findUnique({ where: { id: bookingId }, select: stayBookingSelect });
  if (!b || b.status !== "CONFIRMED" || b.source === "OWNER" || b.channelBlock || !b.listing.upsellEnabled) return [];
  const [rows, asked] = await Promise.all([
    tx.service.findMany({ where: { organizationId: b.organizationId, id: { in: [...serviceIds] }, active: true }, select: serviceSelect }),
    tx.serviceRequest.findMany({ where: { organizationId: b.organizationId, bookingId: b.id, status: ACTIVE_REQUEST }, select: { serviceId: true } }),
  ]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const already = new Set(asked.map((a) => a.serviceId));
  const times = stayTimes(b.organization, b.listing);
  const tz = b.listing.place.timezone;
  const departure = localInstant(b.checkOut, times.checkOutMinutes, tz).getTime();
  const now = opts.now.getTime();
  let input: FeasibilityInput | null = null;
  const out: ProposedService[] = [];
  for (const id of serviceIds) {
    const s = byId.get(id);
    if (!s || already.has(s.id) || out.some((o) => o.id === s.id)) continue;
    const title = pickLocalized(s.title, opts.locale)?.text;
    if (!title) continue;
    const lead = s.leadTimeHours * 3_600_000;
    let adjustment: ProposedService["adjustment"] = null;
    if (s.stayAdjustment && s.stayAdjustMinutes) {
      input ??= await feasibilityInput(tx, b);
      const f = stayAdjustmentFeasibility(s.stayAdjustment, input, s.stayAdjustMinutes);
      if (!f.ok || f.at.getTime() < now + lead) continue;
      adjustment = { kind: s.stayAdjustment, localMinutes: f.minutes };
    } else if (now + lead >= departure) continue;
    out.push({ id: s.id, title, pricingModel: s.pricingModel, unitPriceCents: s.salePriceCents, adjustment });
  }
  return out;
}

/** The proposals of a moment for a stay: its setting (on, services), then proposableServices. */
export async function stayProposals(tx: Tx, bookingId: string, trigger: UpsellTrigger, opts: { now: Date; locale: GuestLocale }): Promise<StayProposals> {
  const b = await tx.booking.findUnique({ where: { id: bookingId }, select: { organizationId: true } });
  if (!b) return { services: [] };
  const setting = await tx.upsellSetting.findUnique({ where: { organizationId_trigger: { organizationId: b.organizationId, trigger } }, select: { enabled: true, serviceIds: true } });
  if (!setting?.enabled) return { services: [] };
  return { services: await proposableServices(tx, bookingId, setting.serviceIds, opts) };
}
