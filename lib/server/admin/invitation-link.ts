import "server-only";
import { headers } from "next/headers";
import { invitationText, whatsappShareLink } from "@/lib/admin/users";
import { staffDateTime } from "@/lib/i18n/staff";
import { notifier } from "@/lib/notifications";
import type { Authorized } from "../authz";
import { organizationName, type IssuedInvitation } from "./users";

/** The link of an invitation as shown once to the associé (Utilisateurs, a partner's page: V2-2). */
export interface IssuedLink {
  email: string;
  link: string;
  whatsapp: string;
  expires: string;
  /** False while no e-mail/WhatsApp provider is configured (lib/notifications): the admin shares the link. */
  delivered: boolean;
}

/** The public origin of the links: BETTER_AUTH_URL (configured), else the request's host. */
async function origin() {
  const configured = process.env.BETTER_AUTH_URL?.replace(/\/+$/, "");
  if (configured) return configured;
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
}

/** Builds the link shown once to the admin, and hands the message to the notifier (no provider yet: not sent). */
export async function shareInvitation(access: Authorized, inv: IssuedInvitation): Promise<IssuedLink> {
  const link = `${await origin()}/invitation/${inv.token}`;
  const message = invitationText({
    organizationName: await organizationName(access.organizationId),
    role: inv.role,
    link,
    inviterName: access.user.name,
    locale: access.user.locale,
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
