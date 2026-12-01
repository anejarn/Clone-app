import "server-only";
import { invitationStatus, type InvitationStatus } from "@/lib/admin/users";
import { canSeePartnerPrices, requestReference } from "@/lib/concierge/catalog";
import { isMonth, monthWindow } from "@/lib/finance/months";
import type { PartnerMonthSummary } from "@/lib/partner/statement";
import { residentReference } from "@/lib/resident/status";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { setUserActive } from "../admin/users";
import { partnerMonths } from "./portal";

/**
 * The partner portal seen from the back-office (V2-2, on a partner's page, associés only): the partner's accounts and
 * the invitations to its space, the months of services carried out with what is still to pay, the payment of a
 * month marked, an account's access removed. Every function takes the caller and only reads or writes their
 * organization's rows: another organization's partner is « introuvable ». Invitations themselves go through
 * lib/server/admin/users.ts (createInvitation with role PARTNER), so the existing flow (link shown once, resend,
 * revoke, /invitation/<token>) is the same as for owners and the team.
 */

const partnerNotFound = () => new AppError(404, "NOT_FOUND", "Partenaire introuvable.");

function requireManager(actor: Authorized) {
  if (!canSeePartnerPrices(actor.user.role)) throw new AppError(403, "FORBIDDEN", "Accès refusé.");
}

async function assertPartner(actor: Authorized, partnerId: string) {
  const p = await db.partner.findFirst({ where: { id: partnerId, organizationId: actor.organizationId }, select: { id: true, name: true, active: true } });
  if (!p) throw partnerNotFound();
  return p;
}

export interface PartnerAccountRow {
  id: string;
  name: string;
  email: string;
  lastSignInAt: Date | null;
  deactivatedAt: Date | null;
  twoFactorEnabled: boolean;
}

export interface PartnerInvitationRow {
  id: string;
  email: string;
  status: InvitationStatus;
  expiresAt: Date;
  createdAt: Date;
}

export interface PartnerPortalAdmin {
  accounts: PartnerAccountRow[];
  invitations: PartnerInvitationRow[];
  months: PartnerMonthSummary[];
}

/** What the partner's page shows about its space. */
export async function partnerPortalAdmin(actor: Authorized, partnerId: string, now = new Date()): Promise<PartnerPortalAdmin> {
  requireManager(actor);
  await assertPartner(actor, partnerId);
  const { organizationId } = actor;
  const [accounts, invitations, months] = await Promise.all([
    db.user.findMany({
      where: { organizationId, partnerId, role: "PARTNER" },
      select: { id: true, name: true, email: true, lastSignInAt: true, deactivatedAt: true, twoFactorEnabled: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
    db.invitation.findMany({
      where: { organizationId, partnerId, role: "PARTNER", acceptedAt: null },
      select: { id: true, email: true, expiresAt: true, createdAt: true, acceptedAt: true, revokedAt: true },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: 20,
    }),
    partnerMonths({ organizationId, partnerId }, now),
  ]);
  return {
    accounts,
    invitations: invitations.map((i) => ({ id: i.id, email: i.email, status: invitationStatus(i, now), expiresAt: i.expiresAt, createdAt: i.createdAt })),
    months: months.filter((m) => m.count > 0),
  };
}

/** Removes a partner account's access (deactivation: signed out everywhere, nothing deleted; reactivated in Utilisateurs). */
export async function revokePartnerAccount(actor: Authorized, partnerId: string, userId: string): Promise<{ changed: boolean }> {
  requireManager(actor);
  await assertPartner(actor, partnerId);
  const u = await db.user.findFirst({ where: { id: userId, organizationId: actor.organizationId, partnerId, role: "PARTNER" }, select: { id: true } });
  if (!u) throw new AppError(404, "NOT_FOUND", "Accès introuvable.");
  return setUserActive(actor, u.id, false);
}

/**
 * Marks paid every service of `month` the partner carried out and that is not paid yet (one audit entry each, with the
 * amount) — the conciergerie's requests and the jobs done at residents' (V2-6). Returns how many and the total. Nothing is posted to the journal (the partner's cost already is).
 */
export async function markPartnerMonthPaid(actor: Authorized, partnerId: string, month: string): Promise<{ count: number; totalCents: number }> {
  requireManager(actor);
  if (!isMonth(month)) throw new AppError(422, "MONTH", "Mois invalide.");
  await assertPartner(actor, partnerId);
  const { from, to } = monthWindow(month);
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; partnerTotalCents: number }[]>`
      SELECT "id", "partnerTotalCents" FROM "service_requests"
      WHERE "organizationId" = ${actor.organizationId} AND "partnerId" = ${partnerId} AND "status" = 'DONE'
        AND "partnerTotalCents" IS NOT NULL AND "partnerPaidAt" IS NULL
        AND "serviceDate" >= ${new Date(`${from}T00:00:00Z`)}::date AND "serviceDate" < ${new Date(`${to}T00:00:00Z`)}::date
      ORDER BY "id" FOR UPDATE`;
    const now = new Date();
    let totalCents = 0;
    for (const r of rows) {
      await tx.serviceRequest.update({ where: { id: r.id }, data: { partnerPaidAt: now, partnerPaidById: actor.user.id } });
      await recordAudit(tx, {
        organizationId: actor.organizationId,
        actorId: actor.user.id,
        action: "service_request.partner_paid",
        targetType: "service_request",
        targetId: r.id,
        details: { amountCents: r.partnerTotalCents, partnerId, month, reference: requestReference(r.id) },
      });
      totalCents += r.partnerTotalCents;
    }
    const jobs = await tx.$queryRaw<{ id: string; costTotalCents: number }[]>`
      SELECT "id", "costTotalCents" FROM "resident_requests"
      WHERE "organizationId" = ${actor.organizationId} AND "partnerId" = ${partnerId} AND "status" = 'DONE'
        AND "costTotalCents" IS NOT NULL AND "partnerPaidAt" IS NULL
        AND "serviceDate" >= ${new Date(`${from}T00:00:00Z`)}::date AND "serviceDate" < ${new Date(`${to}T00:00:00Z`)}::date
      ORDER BY "id" FOR UPDATE`;
    for (const r of jobs) {
      await tx.residentRequest.update({ where: { id: r.id }, data: { partnerPaidAt: now, partnerPaidById: actor.user.id } });
      await recordAudit(tx, { organizationId: actor.organizationId, actorId: actor.user.id, action: "resident.partner_paid", targetType: "resident_request", targetId: r.id, details: { amountCents: r.costTotalCents, partnerId, month, reference: residentReference(r.id) } });
      totalCents += r.costTotalCents;
    }
    return { count: rows.length + jobs.length, totalCents };
  });
}
