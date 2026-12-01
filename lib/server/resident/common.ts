import "server-only";
import { todayInTimeZone } from "@/lib/dates";
import type { Prisma } from "@/lib/generated/prisma/client";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { readSlots, type Slot } from "@/lib/resident/slots";
import { recordAudit, type AuditAction, type AuditEntry } from "../audit";
import { db } from "../db";
import { AppError } from "../errors";

/**
 * Services aux résidents (V2-6, lib/server/resident/): private services the organization sells to the residents of the
 * copropriétés it manages (the copropriétaires, COOWNER accounts) and, since the V2 completion, to the owners of the
 * homes it manages (OWNER accounts, in the owner portal) — maintenance on devis, gas bottles, home cleaning; remote
 * monitoring for copropriétaires only. Every function takes the caller's organization first and touches only its rows
 * (row-level security confines the request as well); a resident sees only their own requests and apartments (their
 * copropriétaire rows, lib/server/syndic/coowner.ts), an owner only the requests they made for their own homes;
 * anything else is « introuvable » (404).
 *
 * A request is at one place (resident_requests_place_check): a lot of a copropriété (coproprieteId, lotId,
 * coproOwnerId) or a managed home (listingId, ownerUserId). `placeSelect` / `placeOf` read either.
 *
 * Money: billed by the organization to the resident or owner, posted to the organization's journal (financial_entries,
 * kind RESIDENT_SERVICE: lib/finance/post.ts syncResidentFinance) when DONE — never to the copropriété's accounts
 * (copro_*). An owner's request is paid directly or, when an associé chose it for that request, deducted from the
 * owner's next statement as a rebilled expense (lib/server/resident/billing.ts).
 */

export const RESIDENT_TZ = MARRAKECH_TIMEZONE;
export const requestNotFound = () => new AppError(404, "NOT_FOUND", "Demande introuvable.");

export const isoOf = (d: Date) => d.toISOString().slice(0, 10);
export const dayOf = (iso: string) => new Date(`${iso}T00:00:00Z`);

export function todayIso(now = Date.now()): string {
  return isoOf(todayInTimeZone(RESIDENT_TZ, now));
}

export interface ResidentSettings {
  leadHours: number;
  cancelNoticeHours: number;
  quoteValidityDays: number;
  slots: Slot[];
}

const FALLBACK_SLOTS: Slot[] = [{ start: 540, end: 720 }];

export async function residentSettings(organizationId: string, tx: Prisma.TransactionClient = db): Promise<ResidentSettings> {
  const o = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { residentLeadHours: true, residentCancelNoticeHours: true, residentQuoteValidityDays: true, residentSlots: true } });
  return { leadHours: o.residentLeadHours, cancelNoticeHours: o.residentCancelNoticeHours, quoteValidityDays: o.residentQuoteValidityDays, slots: readSlots(o.residentSlots) ?? FALLBACK_SLOTS };
}

export async function residentAudit(
  tx: Prisma.TransactionClient,
  organizationId: string,
  actorId: string | null,
  action: AuditAction,
  targetType: AuditEntry["targetType"],
  targetId: string,
  details: Prisma.InputJsonObject = {},
) {
  await recordAudit(tx, { organizationId, actorId, action, targetType, targetId, details });
}

/** Trimmed text within [min, max] characters, else a 422 with `message`. */
export function text(v: unknown, min: number, max: number, message: string): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (s.length < min || s.length > max) throw new AppError(422, "INVALID_FIELD", message);
  return s;
}

/** « Lot A12 · Bâtiment B · étage 3 ». */
export function lotText(lot: { number: string; floor: number | null; building: { name: string } | null }): string {
  return [`Lot ${lot.number}`, lot.building?.name, lot.floor != null ? `étage ${lot.floor}` : null].filter(Boolean).join(" · ");
}

/** The public origin of links in e-mails (BETTER_AUTH_URL), as the partner e-mails. */
export function publicBase(): string {
  return process.env.BETTER_AUTH_URL?.replace(/\/+$/, "") ?? "";
}

/** The place and the person of a request, whichever kind (a lot and its copropriétaire, or a managed home and its owner). */
export const placeSelect = {
  coproprieteId: true,
  listingId: true,
  copropriete: { select: { name: true, address: true, city: true } },
  lot: { select: { number: true, floor: true, building: { select: { name: true } } } },
  coproOwner: { select: { name: true, email: true, phone: true, user: { select: { email: true, portalLocale: true } } } },
  listing: { select: { title: true, address: true, city: true } },
  ownerUser: { select: { name: true, email: true, phone: true, portalLocale: true } },
} satisfies Prisma.ResidentRequestSelect;

type PlaceRow = Prisma.ResidentRequestGetPayload<{ select: typeof placeSelect }>;

export interface RequestPlace {
  /** LOT: an apartment of a copropriété; HOME: a home the organization manages for its owner. */
  kind: "LOT" | "HOME";
  coproprieteId: string | null;
  listingId: string | null;
  /** The copropriété's name, or the home's title. */
  residence: string;
  street: string;
  city: string;
  /** « Lot A12 · Bâtiment B · étage 3 », or the home's title. */
  lot: string;
  /** « Résidence · lot A12 », or the home's title: one line for a journal entry or a task. */
  label: string;
  personName: string;
  email: string | null;
  phone: string | null;
  /** The language the person last chose in their portal (documents follow it), else null. */
  portalLocale: string | null;
  /** The page of the request in the person's portal. */
  portalPath: (requestId: string) => string;
}

export function placeOf(r: PlaceRow): RequestPlace {
  if (r.listing && r.ownerUser) {
    return {
      kind: "HOME",
      coproprieteId: null,
      listingId: r.listingId,
      residence: r.listing.title,
      street: r.listing.address,
      city: r.listing.city,
      lot: r.listing.title,
      label: r.listing.title,
      personName: r.ownerUser.name,
      email: r.ownerUser.email,
      phone: r.ownerUser.phone,
      portalLocale: r.ownerUser.portalLocale,
      portalPath: (id) => `/proprietaire/services/${id}`,
    };
  }
  if (!r.copropriete || !r.lot || !r.coproOwner) throw new Error("resident request without a place");
  const coproprieteId = r.coproprieteId!;
  return {
    kind: "LOT",
    coproprieteId,
    listingId: null,
    residence: r.copropriete.name,
    street: r.copropriete.address,
    city: r.copropriete.city,
    lot: lotText(r.lot),
    label: `${r.copropriete.name}, lot ${r.lot.number}`,
    personName: r.coproOwner.name,
    email: r.coproOwner.email ?? r.coproOwner.user?.email ?? null,
    phone: r.coproOwner.phone,
    portalLocale: r.coproOwner.user?.portalLocale ?? null,
    portalPath: (id) => `/copropriete/${coproprieteId}/services/${id}`,
  };
}

/**
 * Whose requests a portal user reads and acts on: a copropriétaire's row of one copropriété (coownerScope, checked by
 * membership), or an owner's own requests for their homes (ownerScope). `where` confines every query.
 */
export interface ResidentScope {
  organizationId: string;
  userId: string;
  where: Prisma.ResidentRequestWhereInput;
  /** SQL-side check of a locked row (lockRequest). */
  owns: (r: { coproprieteId: string | null; coproOwnerId: string | null; ownerUserId: string | null }) => boolean;
}

export function ownerScope(v: { userId: string; organizationId: string }): ResidentScope {
  return { organizationId: v.organizationId, userId: v.userId, where: { organizationId: v.organizationId, ownerUserId: v.userId, listing: { ownerId: v.userId } }, owns: (r) => r.ownerUserId === v.userId };
}
