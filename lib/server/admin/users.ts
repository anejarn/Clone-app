import "server-only";
import { invitationExpiry, invitationStatus, ROLE_LABEL, type InvitationStatus, type InviteInput } from "@/lib/admin/users";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { Role } from "@/lib/generated/prisma/enums";
import { pluralize } from "@/lib/format";
import { releaseOpenTasks } from "@/lib/operations/sync";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";
import { generateInvitationToken, hashInvitationToken } from "./invitation-token";

/**
 * Utilisateurs (back-office, ADMIN only): members of the organization, invitations, role changes, double
 * authentification reset, deactivation. Every function takes the caller (from requireAdminAction /
 * requireAdminPage, lib/server/authz.ts) and only reads or writes the caller's organization: a user or invitation
 * id of another organization is answered 404, as an unknown one. Changes that touch roles or access run under a
 * per-organization lock (lockMembers) so that two admins can't, together, leave the organization without an ADMIN.
 * Each change is written to audit_logs in the same transaction, and revokes the target's sessions when it changes
 * what they may do.
 */

const userNotFound = () => new AppError(404, "NOT_FOUND", "Utilisateur introuvable.");
const invitationNotFound = () => new AppError(404, "NOT_FOUND", "Invitation introuvable.");

/** Serializes membership changes of one organization (transaction-scoped Postgres advisory lock). */
export async function lockMembers(tx: Prisma.TransactionClient, organizationId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`members:${organizationId}`}))`;
}

/** Signs the user out everywhere. Back-office access is re-read from the database anyway (checkAccess). */
export async function revokeSessions(tx: Prisma.TransactionClient, userId: string) {
  await tx.session.deleteMany({ where: { userId } });
}

/**
 * The rules a role change must keep, inside the members lock. Throws 409 with what to do instead.
 * - The organization keeps at least one active ADMIN.
 * - A propriétaire who owns listings stays OWNER (also enforced by the database: users_owner_role_check).
 */
export async function assertRoleChangeAllowed(
  tx: Prisma.TransactionClient,
  target: {
    id: string;
    role: Role;
    organizationId: string | null;
    deactivatedAt: Date | null;
  },
  role: Role,
) {
  if (target.role === role || !target.organizationId) return;
  if (target.role === "ADMIN" && !target.deactivatedAt) {
    const otherAdmins = await tx.user.count({
      where: {
        organizationId: target.organizationId,
        role: "ADMIN",
        deactivatedAt: null,
        id: { not: target.id },
      },
    });
    if (otherAdmins === 0) {
      throw new AppError(409, "LAST_ADMIN", "C'est le dernier associé (ADMIN) actif de l'organisation : nommez d'abord un autre ADMIN.");
    }
  }
  if (target.role === "OWNER") {
    const listings = await tx.listing.count({ where: { ownerId: target.id } });
    if (listings > 0) {
      throw new AppError(
        409,
        "OWNER_HAS_LISTINGS",
        `Ce propriétaire a ${pluralize(listings, "bien", "biens")} : choisissez d'abord un autre propriétaire pour ${listings > 1 ? "ces biens" : "ce bien"} (Biens → Modifier), puis changez son rôle.`,
      );
    }
  }
}

// ---------- Members ----------

export interface UserFilters {
  role?: Role;
  /** Name, e-mail or phone, case-insensitive. */
  q?: string;
}

/** Members per page of Utilisateurs. */
export const USERS_PER_PAGE = 50;

function memberWhere(organizationId: string, filters: UserFilters): Prisma.UserWhereInput {
  const q = filters.q?.trim();
  return {
    organizationId,
    ...(filters.role && { role: filters.role }),
    ...(q && {
      OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }],
    }),
  };
}

const memberSelect = (organizationId: string) =>
  ({
    id: true,
    name: true,
    email: true,
    phone: true,
    role: true,
    twoFactorEnabled: true,
    lastSignInAt: true,
    deactivatedAt: true,
    createdAt: true,
    invitationsAccepted: {
      where: { organizationId },
      select: { acceptedAt: true },
      orderBy: { acceptedAt: "desc" },
      take: 1,
    },
    _count: { select: { listings: true } },
  }) satisfies Prisma.UserSelect;

// Roles sort in the enum's order (ADMIN, AGENT, OWNER, GUEST: Postgres orders enums by declaration), then by name.
const memberOrder: Prisma.UserOrderByWithRelationInput[] = [{ role: "asc" }, { name: "asc" }, { id: "asc" }];

function memberRow({ invitationsAccepted, _count, ...u }: Prisma.UserGetPayload<{ select: ReturnType<typeof memberSelect> }>) {
  return { ...u, invitedAcceptedAt: invitationsAccepted[0]?.acceptedAt ?? null, listingCount: _count.listings };
}

/** The organization's members (every role, deactivated included), admins first, then agents, owners, by name. */
export async function listOrgUsers(organizationId: string, filters: UserFilters = {}) {
  const rows = await db.user.findMany({ where: memberWhere(organizationId, filters), select: memberSelect(organizationId), orderBy: memberOrder });
  return rows.map(memberRow);
}

/** One page of the members (USERS_PER_PAGE), same order, with the total; a page past the end gives the last one. */
export async function pageOrgUsers(organizationId: string, filters: UserFilters = {}, page = 1, perPage = USERS_PER_PAGE) {
  const where = memberWhere(organizationId, filters);
  const total = await db.user.count({ where });
  const pages = Math.max(1, Math.ceil(total / perPage));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  const rows = await db.user.findMany({ where, select: memberSelect(organizationId), orderBy: memberOrder, skip: (current - 1) * perPage, take: perPage });
  return { rows: rows.map(memberRow), total, page: current, pages, perPage };
}

export type OrgUserRow = Awaited<ReturnType<typeof listOrgUsers>>[number];

/** One member of the organization, or null (unknown, or of another organization). */
export async function getOrgUser(organizationId: string, id: string) {
  const u = await db.user.findFirst({
    where: { id, organizationId },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      twoFactorEnabled: true,
      lastSignInAt: true,
      deactivatedAt: true,
      createdAt: true,
      _count: { select: { listings: true, sessions: true } },
      partner: { select: { id: true, name: true } },
      invitationsAccepted: {
        where: { organizationId },
        select: { acceptedAt: true, invitedBy: { select: { name: true } } },
        orderBy: { acceptedAt: "desc" },
        take: 1,
      },
    },
  });
  if (!u) return null;
  const { _count, invitationsAccepted, ...rest } = u;
  return {
    ...rest,
    listingCount: _count.listings,
    sessionCount: _count.sessions,
    invitation: invitationsAccepted[0] ?? null,
  };
}

export type OrgUser = NonNullable<Awaited<ReturnType<typeof getOrgUser>>>;

async function findTarget(tx: Prisma.TransactionClient, organizationId: string, userId: string) {
  const target = await tx.user.findFirst({
    where: { id: userId, organizationId },
    select: {
      id: true,
      role: true,
      organizationId: true,
      deactivatedAt: true,
      twoFactorEnabled: true,
    },
  });
  if (!target) throw userNotFound();
  return target;
}

/** Changes a member's role at once (their sessions are revoked). Returns whether anything changed. */
export async function changeUserRole(actor: Authorized, userId: string, role: Role): Promise<{ changed: boolean; self: boolean }> {
  const { organizationId } = actor;
  // V2-2: a partner's account is made by an invitation from the partner's page (it names the partner), never here.
  if (role === "PARTNER") throw new AppError(422, "PARTNER_ROLE", "Un accès partenaire s'ouvre par une invitation depuis la fiche du partenaire (Conciergerie → Partenaires).");
  // V2-5: a copropriétaire's account likewise, from the copropriété's page (it names the copropriétaire).
  if (role === "COOWNER") throw new AppError(422, "COOWNER_ROLE", "Un accès copropriétaire s'ouvre par une invitation depuis la copropriété (Syndic → Copropriétaires).");
  return db.$transaction(async (tx) => {
    await lockMembers(tx, organizationId);
    const target = await findTarget(tx, organizationId, userId);
    if (target.role === role) return { changed: false, self: target.id === actor.user.id };
    await assertRoleChangeAllowed(tx, target, role);
    // A copropriétaire's account given another role leaves its copropriétés (copro_owners_user_check).
    if (target.role === "COOWNER") await tx.coproOwner.updateMany({ where: { userId: target.id, organizationId }, data: { userId: null } });
    // A partner's account given another role leaves its partner (users_partner_check).
    await tx.user.update({ where: { id: target.id }, data: { role, ...(target.role === "PARTNER" && { partnerId: null }) } });
    // Field tasks are for ADMIN and AGENT only (tasks_assignee_check): an owner or guest gives theirs back.
    if (role !== "ADMIN" && role !== "AGENT") await releaseOpenTasks(tx, organizationId, target.id);
    // Only an AGENT supervises homes (supervised_listings_role_check): another role leaves its portfolio.
    if (role !== "AGENT") await tx.supervisedListing.deleteMany({ where: { userId: target.id, organizationId } });
    await revokeSessions(tx, target.id);
    await recordAudit(tx, {
      organizationId,
      actorId: actor.user.id,
      action: "user.role_changed",
      targetType: "user",
      targetId: target.id,
      details: { from: target.role, to: role },
    });
    return { changed: true, self: target.id === actor.user.id };
  });
}

/**
 * Lost phone: turns off a member's double authentification (secret and backup codes deleted) and signs them out
 * everywhere; staff must enroll again at their next sign-in (checkAccess sends them to /admin/securite). Not on
 * oneself (use Sécurité du compte). The caller checks the acting admin's password first (see the action).
 */
export async function resetUserTwoFactor(actor: Authorized, userId: string) {
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    await lockMembers(tx, organizationId);
    const target = await findTarget(tx, organizationId, userId);
    if (target.id === actor.user.id) {
      throw new AppError(422, "SELF", "Pour votre propre compte, passez par « Sécurité du compte ».");
    }
    const rows = await tx.twoFactor.deleteMany({
      where: { userId: target.id },
    });
    if (!target.twoFactorEnabled && rows.count === 0) {
      throw new AppError(409, "NO_TWO_FACTOR", "Ce compte n'a pas de double authentification à réinitialiser.");
    }
    await tx.user.update({
      where: { id: target.id },
      data: { twoFactorEnabled: false },
    });
    await revokeSessions(tx, target.id);
    await recordAudit(tx, {
      organizationId,
      actorId: actor.user.id,
      action: "user.two_factor_reset",
      targetType: "user",
      targetId: target.id,
    });
  });
}

/**
 * Soft deactivation: the account can't sign in (lib/server/auth.ts) and is signed out everywhere; nothing is
 * deleted (bookings, listings, history stay). Reactivation gives access back with the same role. Not on oneself.
 */
export async function setUserActive(actor: Authorized, userId: string, active: boolean): Promise<{ changed: boolean }> {
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    await lockMembers(tx, organizationId);
    const target = await findTarget(tx, organizationId, userId);
    if (target.id === actor.user.id) throw new AppError(422, "SELF", "Vous ne pouvez pas désactiver votre propre compte.");
    if (active === !target.deactivatedAt) return { changed: false };
    if (!active && target.role === "ADMIN") {
      const otherAdmins = await tx.user.count({
        where: {
          organizationId,
          role: "ADMIN",
          deactivatedAt: null,
          id: { not: target.id },
        },
      });
      if (otherAdmins === 0) throw new AppError(409, "LAST_ADMIN", "C'est le dernier associé (ADMIN) actif de l'organisation.");
    }
    await tx.user.update({
      where: { id: target.id },
      data: { deactivatedAt: active ? null : new Date() },
    });
    if (!active) {
      await revokeSessions(tx, target.id);
      // Their open field tasks go back to "unassigned", for an associé to give to someone else.
      await releaseOpenTasks(tx, organizationId, target.id);
    }
    await recordAudit(tx, {
      organizationId,
      actorId: actor.user.id,
      action: active ? "user.reactivated" : "user.deactivated",
      targetType: "user",
      targetId: target.id,
    });
    return { changed: true };
  });
}

// ---------- Invitations ----------

export interface InvitationRow {
  id: string;
  email: string;
  role: Role;
  phone: string | null;
  status: InvitationStatus;
  expiresAt: Date;
  createdAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  invitedByName: string | null;
}

/** Open invitations (pending or expired) and the latest closed ones, newest first. */
export async function listInvitations(organizationId: string, now = new Date()): Promise<InvitationRow[]> {
  const rows = await db.invitation.findMany({
    where: { organizationId },
    select: {
      id: true,
      email: true,
      role: true,
      phone: true,
      expiresAt: true,
      createdAt: true,
      acceptedAt: true,
      revokedAt: true,
      updatedAt: true,
      invitedBy: { select: { name: true } },
    },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take: 100,
  });
  return rows.map(({ invitedBy, updatedAt: _u, ...r }) => ({
    ...r,
    status: invitationStatus(r, now),
    invitedByName: invitedBy?.name ?? null,
  }));
}

/** V2-2: an invitation to a partner's space, made from the partner's page. */
export interface PartnerInviteInput {
  email: string;
  phone: string | null;
  role: "PARTNER";
  partnerId: string;
}

/** V2-5: an invitation to the copropriétaires' portal, made from a copropriété's page for one of its copropriétaires. */
export interface CoownerInviteInput {
  email: string;
  phone: string | null;
  role: "COOWNER";
  coproOwnerId: string;
}

export interface IssuedInvitation {
  id: string;
  email: string;
  role: Role;
  phone: string | null;
  expiresAt: Date;
  /** The secret for the link. Returned once, never stored. */
  token: string;
}

/**
 * Invites someone to the organization. Refused when the address is already a member (change their role instead)
 * or has an invitation still pending (resend or revoke it). An expired open invitation for the same address is
 * renewed. Accounts outside the organization are not revealed: the check happens at acceptance.
 */
export async function createInvitation(actor: Authorized, input: InviteInput | PartnerInviteInput | CoownerInviteInput, now = new Date()): Promise<IssuedInvitation> {
  const { organizationId } = actor;
  const token = generateInvitationToken();
  const partnerId = input.role === "PARTNER" ? input.partnerId : null;
  const coproOwnerId = input.role === "COOWNER" ? input.coproOwnerId : null;
  const data = {
    role: input.role,
    phone: input.phone,
    partnerId,
    coproOwnerId,
    tokenHash: hashInvitationToken(token),
    expiresAt: invitationExpiry(now),
    invitedById: actor.user.id,
  };
  const inv = await db.$transaction(async (tx) => {
    await lockMembers(tx, organizationId);
    if (partnerId) {
      // V2-2: the partner must be an active partner of the organization (else « introuvable », like another's).
      const partner = await tx.partner.findFirst({ where: { id: partnerId, organizationId }, select: { active: true } });
      if (!partner) throw new AppError(404, "NOT_FOUND", "Partenaire introuvable.");
      if (!partner.active) throw new AppError(409, "PARTNER_INACTIVE", "Ce partenaire est désactivé : réactivez-le avant de l'inviter.");
    }
    if (coproOwnerId) {
      // V2-5: a copropriétaire of the organization not linked to an account yet.
      const owner = await tx.coproOwner.findFirst({ where: { id: coproOwnerId, organizationId }, select: { userId: true } });
      if (!owner) throw new AppError(404, "NOT_FOUND", "Copropriétaire introuvable.");
      if (owner.userId) throw new AppError(409, "COOWNER_LINKED", "Ce copropriétaire a déjà un accès à son espace.");
    }
    const member = await tx.user.findFirst({
      where: { email: input.email, organizationId },
      select: { role: true },
    });
    if (member) {
      throw new AppError(
        409,
        "ALREADY_MEMBER",
        `Cette adresse est déjà membre de l'organisation (${ROLE_LABEL[member.role]}) : changez son rôle dans la liste.`,
      );
    }
    const open = await tx.invitation.findFirst({
      where: {
        organizationId,
        email: input.email,
        acceptedAt: null,
        revokedAt: null,
      },
      select: { id: true, expiresAt: true },
    });
    if (open && open.expiresAt > now) {
      throw new AppError(409, "INVITATION_PENDING", "Une invitation est déjà en attente pour cette adresse : renvoyez-la ou révoquez-la.");
    }
    const row = open
      ? await tx.invitation.update({ where: { id: open.id }, data })
      : await tx.invitation.create({
          data: { ...data, organizationId, email: input.email },
        });
    await recordAudit(tx, {
      organizationId,
      actorId: actor.user.id,
      action: "invitation.created",
      targetType: "invitation",
      targetId: row.id,
      details: { email: row.email, role: row.role, ...(partnerId && { partnerId }), ...(coproOwnerId && { coproOwnerId }) },
    });
    return row;
  });
  return {
    id: inv.id,
    email: inv.email,
    role: inv.role,
    phone: inv.phone,
    expiresAt: inv.expiresAt,
    token,
  };
}

/** A new link (new token, new 7-day validity) for a pending or expired invitation; the previous link stops working. */
export async function resendInvitation(actor: Authorized, invitationId: string, now = new Date()): Promise<IssuedInvitation> {
  const { organizationId } = actor;
  const token = generateInvitationToken();
  const inv = await db.$transaction(async (tx) => {
    await lockMembers(tx, organizationId);
    const found = await tx.invitation.findFirst({
      where: { id: invitationId, organizationId },
    });
    if (!found) throw invitationNotFound();
    const status = invitationStatus(found, now);
    if (status === "ACCEPTED") throw new AppError(409, "INVITATION_ACCEPTED", "Cette invitation a déjà été acceptée.");
    if (status === "REVOKED") throw new AppError(409, "INVITATION_REVOKED", "Cette invitation a été révoquée : créez-en une nouvelle.");
    const row = await tx.invitation.update({
      where: { id: found.id },
      data: {
        tokenHash: hashInvitationToken(token),
        expiresAt: invitationExpiry(now),
        invitedById: actor.user.id,
      },
    });
    await recordAudit(tx, {
      organizationId,
      actorId: actor.user.id,
      action: "invitation.resent",
      targetType: "invitation",
      targetId: row.id,
      details: { email: row.email, ...(row.partnerId && { partnerId: row.partnerId }) },
    });
    return row;
  });
  return {
    id: inv.id,
    email: inv.email,
    role: inv.role,
    phone: inv.phone,
    expiresAt: inv.expiresAt,
    token,
  };
}

/** The link stops working at once. An accepted invitation can't be revoked (change the member's role instead). */
export async function revokeInvitation(actor: Authorized, invitationId: string): Promise<{ changed: boolean }> {
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    await lockMembers(tx, organizationId);
    const found = await tx.invitation.findFirst({
      where: { id: invitationId, organizationId },
    });
    if (!found) throw invitationNotFound();
    if (found.acceptedAt) throw new AppError(409, "INVITATION_ACCEPTED", "Cette invitation a déjà été acceptée : changez plutôt le rôle du membre.");
    if (found.revokedAt) return { changed: false };
    await tx.invitation.update({
      where: { id: found.id },
      data: { revokedAt: new Date() },
    });
    await recordAudit(tx, {
      organizationId,
      actorId: actor.user.id,
      action: "invitation.revoked",
      targetType: "invitation",
      targetId: found.id,
      details: { email: found.email, ...(found.partnerId && { partnerId: found.partnerId }) },
    });
    return { changed: true };
  });
}

/** The organization's name, for messages. */
export async function organizationName(organizationId: string) {
  return (
    await db.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { name: true },
    })
  ).name;
}
