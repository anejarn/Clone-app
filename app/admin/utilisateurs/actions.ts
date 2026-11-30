"use server";

import { fill, staffDateTime, staffMessages } from "@/lib/i18n/staff";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { fieldErrorsOf, invitationText, inviteSchema, roleSchema, whatsappShareLink, type FieldErrors } from "@/lib/admin/users";
import { notifier } from "@/lib/notifications";
import {
  changeUserRole,
  createInvitation,
  organizationName,
  resendInvitation,
  resetUserTwoFactor,
  revokeInvitation,
  setUserActive,
  type IssuedInvitation,
} from "@/lib/server/admin/users";
import { auth } from "@/lib/server/auth";
import { requireAdminAction, type Authorized } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { ID_RE } from "@/lib/server/schemas";
import { addOwnerDocument, deleteOwnerDocument, MAX_OWNER_DOCUMENT_BYTES } from "@/lib/server/owner/documents";
import type { OwnerDocumentKind } from "@/lib/generated/prisma/enums";

/**
 * Utilisateurs (ADMIN only). Every action checks the session, the role and double authentification again
 * (requireAdminAction), and only touches the caller's organization: ids come from the browser and are looked up
 * within that organization (404 otherwise). Rules and audit trail: lib/server/admin/users.ts.
 */

export interface IssuedLink {
  email: string;
  link: string;
  whatsapp: string;
  expires: string;
  /** False while no e-mail/WhatsApp provider is configured (lib/notifications): the admin shares the link. */
  delivered: boolean;
}

export interface InviteState {
  error?: string;
  fieldErrors?: FieldErrors;
  values?: Record<string, string>;
  issued?: IssuedLink;
}

export interface ActionState {
  error?: string;
  message?: string;
}

export interface LinkResult {
  error?: string;
  issued?: IssuedLink;
}

/** The flash messages in the member's language (lib/i18n/staff `users.act`). */
const texts = (a: { user: { locale?: Parameters<typeof staffMessages>[0] } }) => staffMessages(a.user.locale).users.act;

function failure(e: unknown): { error: string } {
  if (e instanceof AppError) return { error: e.message };
  throw e;
}

/** The public origin of the links: BETTER_AUTH_URL (configured), else the request's host. */
async function origin() {
  const configured = process.env.BETTER_AUTH_URL?.replace(/\/+$/, "");
  if (configured) return configured;
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
}

/** Builds the link shown once to the admin, and hands the message to the notifier (no provider yet: not sent). */
async function share(access: Authorized, inv: IssuedInvitation): Promise<IssuedLink> {
  const link = `${await origin()}/invitation/${inv.token}`;
  const message = invitationText({
    organizationName: await organizationName(access.organizationId),
    role: inv.role,
    link,
    inviterName: access.user.name,
  });
  const result = await notifier().send({
    kind: "invitation",
    to: { email: inv.email, phone: inv.phone },
    ...message,
    channels: ["email", "whatsapp"],
  });
  return {
    email: inv.email,
    link,
    whatsapp: whatsappShareLink(message.text, inv.phone),
    expires: staffDateTime(inv.expiresAt, access.user.locale ?? "fr"),
    delivered: result.delivered,
  };
}

export async function inviteUserAction(_prev: InviteState, form: FormData): Promise<InviteState> {
  const access = await requireAdminAction("/admin/utilisateurs").catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  const values = {
    email: String(form.get("email") ?? ""),
    role: String(form.get("role") ?? ""),
    phone: String(form.get("phone") ?? ""),
  };
  const parsed = inviteSchema.safeParse(values);
  if (!parsed.success)
    return {
      error: t.fixFields,
      fieldErrors: fieldErrorsOf(parsed.error),
      values,
    };
  try {
    const inv = await createInvitation(access, parsed.data);
    const issued = await share(access, inv);
    refresh();
    return { issued };
  } catch (e) {
    return { ...failure(e), values };
  }
}

export async function resendInvitationAction(invitationId: string): Promise<LinkResult> {
  const access = await requireAdminAction("/admin/utilisateurs").catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (typeof invitationId !== "string" || !ID_RE.test(invitationId)) return { error: t.invitationNotFound };
  try {
    const issued = await share(access, await resendInvitation(access, invitationId));
    refresh();
    return { issued };
  } catch (e) {
    return failure(e);
  }
}

export async function revokeInvitationAction(invitationId: string): Promise<ActionState> {
  const access = await requireAdminAction("/admin/utilisateurs").catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (typeof invitationId !== "string" || !ID_RE.test(invitationId)) return { error: t.invitationNotFound };
  try {
    await revokeInvitation(access, invitationId);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.revoked };
}

export async function changeRoleAction(userId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const access = await requireAdminAction("/admin/utilisateurs").catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (typeof userId !== "string" || !ID_RE.test(userId)) return { error: t.userNotFound };
  const role = roleSchema.safeParse(form.get("role"));
  if (!role.success) return { error: t.unknownRole };
  let result: { changed: boolean; self: boolean };
  try {
    result = await changeUserRole(access, userId, role.data);
  } catch (e) {
    return failure(e);
  }
  // Demoting oneself signs oneself out (sessions revoked).
  if (result.self && result.changed) redirect("/login");
  refresh();
  return {
    message: result.changed ? t.roleChanged : t.roleSame,
  };
}

export async function resetTwoFactorAction(userId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const access = await requireAdminAction("/admin/utilisateurs").catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (typeof userId !== "string" || !ID_RE.test(userId)) return { error: t.userNotFound };
  if (form.get("confirm") !== "on") return { error: t.confirm };
  const password = form.get("password");
  if (typeof password !== "string" || !password) return { error: t.password };
  // The acting admin's own password, checked by Better Auth against their session.
  try {
    await auth.api.verifyPassword({
      body: { password },
      headers: await headers(),
    });
  } catch {
    return { error: t.wrongPassword };
  }
  try {
    await resetUserTwoFactor(access, userId);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return {
    message: t.reset,
  };
}

export async function setUserActiveAction(userId: string, active: boolean, _prev: ActionState, form: FormData): Promise<ActionState> {
  const access = await requireAdminAction("/admin/utilisateurs").catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (typeof userId !== "string" || !ID_RE.test(userId)) return { error: t.userNotFound };
  if (typeof active !== "boolean") return { error: t.unknownAction };
  if (!active && form.get("confirm") !== "on") return { error: t.confirm };
  try {
    await setUserActive(access, userId, active);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return {
    message: active ? t.reactivated : t.deactivated,
  };
}

// ---------- Documents shared with an owner (Lot 6b) ----------

export interface DocumentState extends ActionState {
  saved?: number;
}

export async function addOwnerDocumentAction(ownerId: string, prev: DocumentState, form: FormData): Promise<DocumentState> {
  const access = await requireAdminAction("/admin/utilisateurs").catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (typeof ownerId !== "string" || !ID_RE.test(ownerId)) return { error: t.userNotFound };
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: t.chooseFile };
  if (file.size > MAX_OWNER_DOCUMENT_BYTES) return { error: fill(t.fileTooBig, { max: MAX_OWNER_DOCUMENT_BYTES / 1024 / 1024 }) };
  const listingId = String(form.get("listingId") ?? "");
  const kind = String(form.get("kind") ?? "") as OwnerDocumentKind;
  try {
    await addOwnerDocument(access, { ownerId, listingId: listingId && ID_RE.test(listingId) ? listingId : null, kind, title: String(form.get("title") ?? ""), validUntil: String(form.get("validUntil") ?? "") || null }, new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.docAdded, saved: (prev.saved ?? 0) + 1 };
}

export async function deleteOwnerDocumentAction(id: string): Promise<ActionState> {
  const access = await requireAdminAction("/admin/utilisateurs").catch(failure);
  if ("error" in access) return access;
  const t = texts(access);
  if (typeof id !== "string" || !ID_RE.test(id)) return { error: t.docNotFound };
  try {
    await deleteOwnerDocument(access, id);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: t.docDeleted };
}
