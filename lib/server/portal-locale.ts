import "server-only";
import type { Role } from "@/lib/generated/prisma/enums";
import { isDocLocale } from "@/lib/i18n/documents";
import { checkAccess } from "./authz";
import { db } from "./db";

/**
 * Remembers the language an account chose in its portal (owner, partner, copropriétaire: users.portalLocale), so that
 * the e-mails and PDFs sent to it later are written in it (lib/i18n/documents). Called by the portals' /langue routes
 * next to their cookie; best effort: not signed in, another role or a failure changes nothing.
 */
export async function rememberPortalLocale(request: Request, roles: Role[], locale: unknown): Promise<void> {
  if (!isDocLocale(locale)) return;
  try {
    const access = await checkAccess(roles, { headers: request.headers });
    if (!access.ok) return;
    await db.user.updateMany({ where: { id: access.user.id, organizationId: access.organizationId }, data: { portalLocale: locale } });
  } catch (e) {
    console.error("portal language not saved", e);
  }
}
