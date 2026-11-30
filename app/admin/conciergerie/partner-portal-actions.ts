"use server";

import { refresh } from "next/cache";
import { fieldErrorsOf, inviteSchema, type FieldErrors } from "@/lib/admin/users";
import { CONCIERGE_MANAGE_PATH } from "@/lib/admin/sections";
import { fill, staffMessages, staffMad } from "@/lib/i18n/staff";
import { shareInvitation, type IssuedLink } from "@/lib/server/admin/invitation-link";
import { createInvitation, resendInvitation, revokeInvitation } from "@/lib/server/admin/users";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { markPartnerMonthPaid, revokePartnerAccount } from "@/lib/server/partner/admin";
import { db } from "@/lib/server/db";
import { ID_RE } from "@/lib/server/schemas";

/**
 * The partner portal from a partner's page (V2-2), associés only: invite an access (the existing invitation flow, role
 * PARTNER, for this partner), resend or revoke an invitation, remove an access, mark a month's services paid. Every
 * action checks the session, the role and double authentification again (requireAdminAction(CONCIERGE_MANAGE_PATH))
 * and only touches the caller's organization; the partner, the invitation and the account must be this partner's.
 */

export interface PartnerPortalState {
  error?: string;
  fieldErrors?: FieldErrors;
  values?: Record<string, string>;
  message?: string;
  issued?: IssuedLink;
}

const valid = (id: unknown): id is string => typeof id === "string" && ID_RE.test(id);
const texts = (a: { user: { locale?: Parameters<typeof staffMessages>[0] } }) => staffMessages(a.user.locale).concierge;

function failure(e: unknown): { error: string } {
  if (e instanceof AppError) return { error: e.message };
  throw e;
}

/** An invitation of this organization that is a PARTNER invitation for this partner (else « introuvable »). */
async function partnerInvitation(organizationId: string, partnerId: string, invitationId: string) {
  return db.invitation.findFirst({ where: { id: invitationId, organizationId, partnerId, role: "PARTNER" }, select: { id: true } });
}

export async function invitePartnerAction(partnerId: string, _prev: PartnerPortalState, form: FormData): Promise<PartnerPortalState> {
  const a = await requireAdminAction(CONCIERGE_MANAGE_PATH).catch(failure);
  if ("error" in a) return a;
  const c = texts(a);
  if (!valid(partnerId)) return { error: c.act.partnerNotFound };
  const values = { email: String(form.get("email") ?? ""), phone: String(form.get("phone") ?? "") };
  // The same checks as Utilisateurs (e-mail, phone); the role is PARTNER, for this partner only.
  const parsed = inviteSchema.safeParse({ ...values, role: "OWNER" });
  if (!parsed.success) return { error: c.act.fixFields, fieldErrors: fieldErrorsOf(parsed.error), values };
  try {
    const inv = await createInvitation(a, { email: parsed.data.email, phone: parsed.data.phone, role: "PARTNER", partnerId });
    const issued = await shareInvitation(a, inv);
    refresh();
    return { issued, message: c.portal.invited };
  } catch (e) {
    return { ...failure(e), values };
  }
}

export async function resendPartnerInvitationAction(partnerId: string, invitationId: string): Promise<PartnerPortalState> {
  const a = await requireAdminAction(CONCIERGE_MANAGE_PATH).catch(failure);
  if ("error" in a) return a;
  const c = texts(a);
  if (!valid(partnerId) || !valid(invitationId) || !(await partnerInvitation(a.organizationId, partnerId, invitationId))) return { error: staffMessages(a.user.locale).users.act.invitationNotFound };
  try {
    const issued = await shareInvitation(a, await resendInvitation(a, invitationId));
    refresh();
    return { issued, message: c.portal.invited };
  } catch (e) {
    return failure(e);
  }
}

export async function revokePartnerInvitationAction(partnerId: string, invitationId: string): Promise<PartnerPortalState> {
  const a = await requireAdminAction(CONCIERGE_MANAGE_PATH).catch(failure);
  if ("error" in a) return a;
  const c = texts(a);
  if (!valid(partnerId) || !valid(invitationId) || !(await partnerInvitation(a.organizationId, partnerId, invitationId))) return { error: staffMessages(a.user.locale).users.act.invitationNotFound };
  try {
    await revokeInvitation(a, invitationId);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: c.portal.invitationRevoked };
}

export async function revokePartnerAccessAction(partnerId: string, userId: string): Promise<PartnerPortalState> {
  const a = await requireAdminAction(CONCIERGE_MANAGE_PATH).catch(failure);
  if ("error" in a) return a;
  const c = texts(a);
  if (!valid(partnerId) || !valid(userId)) return { error: c.portal.accessNotFound };
  try {
    await revokePartnerAccount(a, partnerId, userId);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: c.portal.revoked };
}

export async function markPartnerMonthPaidAction(partnerId: string, month: string): Promise<PartnerPortalState> {
  const a = await requireAdminAction(CONCIERGE_MANAGE_PATH).catch(failure);
  if ("error" in a) return a;
  const c = texts(a);
  if (!valid(partnerId)) return { error: c.act.partnerNotFound };
  if (typeof month !== "string") return { error: c.portal.monthInvalid };
  let r: { count: number; totalCents: number };
  try {
    r = await markPartnerMonthPaid(a, partnerId, month);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: `${fill(c.portal.markedPaid, { n: r.count })} ${staffMad(r.totalCents, a.user.locale ?? "fr")}` };
}
