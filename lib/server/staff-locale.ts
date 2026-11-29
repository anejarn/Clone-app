import "server-only";
import type { StaffLocale } from "@/lib/i18n/staff";
import type { Authorized } from "./authz";
import { db } from "./db";

/**
 * The member's back-office language (users.interfaceLocale). Only their own row, in their organization: the request
 * is already bound to it (checkAccess), so row-level security confines the update too.
 */
export async function setInterfaceLocale(access: Authorized, locale: StaffLocale): Promise<void> {
  await db.user.updateMany({ where: { id: access.user.id, organizationId: access.organizationId }, data: { interfaceLocale: locale } });
}
