import "server-only";
import { invitationStatus, type AcceptInput, type InvitationStatus } from "@/lib/admin/users";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { Role } from "@/lib/generated/prisma/enums";
import { assertRoleChangeAllowed, lockMembers } from "./admin/users";
import { hashInvitationToken, TOKEN_RE } from "./admin/invitation-token";
import { recordAudit } from "./audit";
import { auth } from "./auth";
import { db } from "./db";
import { bindRequestToOrganization, runAsSystem, runInOrganization } from "./db-scope";
import { AppError } from "./errors";

/**
 * Accepting an invitation (/invitation/<token>, public). The token is looked up by its hash; it works once, until
 * it expires or is revoked or resent. Two ways in:
 * - no account with the invited e-mail: the invitee chooses a name and a password; the account is created with the
 *   invited role in the inviting organization (e-mail taken as verified: only the person who got the link can
 *   use it);
 * - an account exists: the invitee signs in with it, then accepts; the account gets the role and the organization,
 *   unless it already belongs to another organization (an account never moves between organizations).
 * Public sign-up is unchanged: it always creates a GUEST without organization (lib/server/auth.ts).
 */

export interface InvitationView {
  status: InvitationStatus;
  email: string;
  role: Role;
  organizationName: string;
  /** An account with this e-mail exists (the invitee then signs in instead of creating one). */
  accountExists: boolean;
  /** V2-2: the partner a PARTNER invitation is for. */
  partnerName: string | null;
  /** V2-5: the copropriété a COOWNER invitation is for. */
  coproprieteName: string | null;
  acceptedById: string | null;
}

async function findByToken(token: string, tx: Prisma.TransactionClient = db) {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) return null;
  return tx.invitation.findUnique({
    where: { tokenHash: hashInvitationToken(token) },
    include: { organization: { select: { name: true } }, partner: { select: { name: true } }, coproOwner: { select: { copropriete: { select: { name: true } } } } },
  });
}

/**
 * The organization of an invitation token, or null. Before the token is known to name one, no organization is: the
 * lookup by hash runs on the owner role (documented bypass, docs/DEPLOIEMENT.md); the request is then confined to it.
 */
async function invitationOrganization(token: string): Promise<string | null> {
  const inv = await runAsSystem("invitation token lookup", () => findByToken(token));
  if (inv) bindRequestToOrganization(inv.organizationId);
  return inv?.organizationId ?? null;
}

const NOT_FOUND = () => new AppError(404, "INVITATION_NOT_FOUND", "Invitation introuvable. Vérifiez le lien, ou demandez-en un nouveau.");

/** Runs fn confined to the invitation's organization (the claim inside fn checks the token again). */
async function inInvitationOrganization<T>(token: string, fn: () => Promise<T>): Promise<T> {
  const organizationId = await invitationOrganization(token);
  if (!organizationId) throw NOT_FOUND();
  return runInOrganization(organizationId, fn);
}

/** What the invitation page shows; null for an unknown (or replaced) token. */
export async function viewInvitation(token: string, now = new Date()): Promise<InvitationView | null> {
  const organizationId = await invitationOrganization(token);
  if (!organizationId) return null;
  const inv = await findByToken(token);
  if (!inv) return null;
  const accountExists = (await db.user.count({ where: { email: inv.email } })) > 0;
  return {
    status: invitationStatus(inv, now),
    email: inv.email,
    role: inv.role,
    organizationName: inv.organization.name,
    accountExists,
    partnerName: inv.partner?.name ?? null,
    coproprieteName: inv.coproOwner?.copropriete.name ?? null,
    acceptedById: inv.acceptedById,
  };
}

const MESSAGES: Record<Exclude<InvitationStatus, "PENDING">, string> = {
  ACCEPTED: "Cette invitation a déjà été utilisée.",
  REVOKED: "Cette invitation a été annulée. Demandez un nouveau lien à l'équipe.",
  EXPIRED: "Cette invitation a expiré. Demandez un nouveau lien à l'équipe.",
};

/**
 * Finds the invitation, takes its organization's members lock, and claims it (acceptedAt) only if it is still
 * pending: two accepts of the same link can't both succeed. Throws when the link no longer works.
 */
async function claim(tx: Prisma.TransactionClient, token: string, now: Date) {
  const inv = await findByToken(token, tx);
  if (!inv) throw NOT_FOUND();
  await lockMembers(tx, inv.organizationId);
  const claimed = await tx.invitation.updateMany({
    where: {
      id: inv.id,
      tokenHash: inv.tokenHash,
      acceptedAt: null,
      revokedAt: null,
      expiresAt: { gt: now },
    },
    data: { acceptedAt: now },
  });
  if (claimed.count === 0) {
    const fresh = await tx.invitation.findUnique({ where: { id: inv.id } });
    const status = fresh && fresh.tokenHash === inv.tokenHash ? invitationStatus(fresh, now) : "REVOKED";
    throw new AppError(409, `INVITATION_${status}`, MESSAGES[status === "PENDING" ? "ACCEPTED" : status]);
  }
  return inv;
}

/**
 * V2-5: a COOWNER invitation links the account to its copropriétaire (one account may be the copropriétaire of several
 * copropriétés). The copropriétaire must still be free (an associé may have linked it meanwhile).
 */
async function linkCoowner(tx: Prisma.TransactionClient, inv: { coproOwnerId: string | null; organizationId: string }, userId: string) {
  if (!inv.coproOwnerId) return;
  const linked = await tx.coproOwner.updateMany({ where: { id: inv.coproOwnerId, organizationId: inv.organizationId, OR: [{ userId: null }, { userId }] }, data: { userId } });
  if (linked.count === 0) throw new AppError(409, "COOWNER_LINKED", "Ce copropriétaire a déjà un accès à son espace.");
}

/** Creates the invitee's account (no account must exist with that e-mail). Returns what to sign in with. */
export async function acceptWithNewAccount(token: string, input: AcceptInput, now = new Date()) {
  // Hashing is slow (scrypt): before the transaction, so the lock is held briefly.
  const password = await (await auth.$context).password.hash(input.password);
  return inInvitationOrganization(token, () => db.$transaction(async (tx) => {
    const inv = await claim(tx, token, now);
    if (await tx.user.count({ where: { email: inv.email } })) {
      throw new AppError(409, "ACCOUNT_EXISTS", "Un compte existe déjà avec cette adresse : connectez-vous pour accepter l'invitation.");
    }
    const user = await tx.user.create({
      data: {
        name: input.name,
        email: inv.email,
        emailVerified: true,
        role: inv.role,
        organizationId: inv.organizationId,
        phone: inv.phone,
        partnerId: inv.partnerId,
      },
    });
    await tx.account.create({
      data: {
        id: `acc_${user.id}`,
        accountId: user.id,
        providerId: "credential",
        userId: user.id,
        password,
      },
    });
    await tx.invitation.update({
      where: { id: inv.id },
      data: { acceptedById: user.id },
    });
    await linkCoowner(tx, inv, user.id);
    await recordAudit(tx, {
      organizationId: inv.organizationId,
      actorId: user.id,
      action: "invitation.accepted",
      targetType: "invitation",
      targetId: inv.id,
      details: { email: inv.email, role: inv.role, newAccount: true, ...(inv.partnerId && { partnerId: inv.partnerId }), ...(inv.coproOwnerId && { coproOwnerId: inv.coproOwnerId }) },
    });
    return { userId: user.id, email: user.email, role: user.role };
  }));
}

/** The signed-in user accepts: their e-mail must be the invited one. */
export async function acceptWithExistingAccount(token: string, userId: string, now = new Date()) {
  return inInvitationOrganization(token, () => db.$transaction(async (tx) => {
    const inv = await claim(tx, token, now);
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        role: true,
        organizationId: true,
        deactivatedAt: true,
        phone: true,
      },
    });
    if (!user || user.email.toLowerCase() !== inv.email) {
      throw new AppError(403, "WRONG_ACCOUNT", "Cette invitation est destinée à une autre adresse e-mail.");
    }
    if (user.deactivatedAt) throw new AppError(403, "ACCOUNT_DEACTIVATED", "Ce compte est désactivé. Contactez l'équipe.");
    if (user.organizationId && user.organizationId !== inv.organizationId) {
      throw new AppError(409, "OTHER_ORGANIZATION", "Ce compte appartient déjà à une autre organisation : acceptez avec une autre adresse e-mail.");
    }
    // Already a member (e.g. turned into a guest since): the usual role-change rules apply.
    await assertRoleChangeAllowed(tx, { ...user, organizationId: user.organizationId }, inv.role);
    // V2-5: a copropriétaire's account given another role leaves its copropriétés (copro_owners_user_check).
    if (user.role === "COOWNER" && inv.role !== "COOWNER") await tx.coproOwner.updateMany({ where: { userId: user.id, organizationId: inv.organizationId }, data: { userId: null } });
    await tx.user.update({
      where: { id: user.id },
      data: {
        role: inv.role,
        organizationId: inv.organizationId,
        // V2-2: a PARTNER invitation links the account to its partner; any other role leaves it (users_partner_check).
        partnerId: inv.partnerId,
        ...(!user.phone && inv.phone && { phone: inv.phone }),
      },
    });
    await tx.invitation.update({
      where: { id: inv.id },
      data: { acceptedById: user.id },
    });
    await linkCoowner(tx, inv, user.id);
    await recordAudit(tx, {
      organizationId: inv.organizationId,
      actorId: user.id,
      action: "invitation.accepted",
      targetType: "invitation",
      targetId: inv.id,
      details: {
        email: inv.email,
        role: inv.role,
        from: user.role,
        newAccount: false,
        ...(inv.partnerId && { partnerId: inv.partnerId }),
        ...(inv.coproOwnerId && { coproOwnerId: inv.coproOwnerId }),
      },
    });
    return { userId: user.id, email: user.email, role: inv.role };
  }));
}
