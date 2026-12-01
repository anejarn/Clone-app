import "server-only";
import { headers as requestHeaders } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { adminSection, STAFF_ROLES, TWO_FACTOR_SETUP_PATH, type AdminPath } from "@/lib/admin/sections";
import type { Role } from "@/lib/generated/prisma/enums";
import { staffLocale, type StaffLocale } from "@/lib/i18n/staff";
import { auth } from "./auth";
import { bindRequestToOrganization } from "./db-scope";
import { bindRequestStaffLocale } from "./request-locale";
import { AppError } from "./errors";

/**
 * Server-side access control for organization members (ADMIN, AGENT, OWNER). Every back-office page, server
 * action and API handler goes through one of the three wrappers below, which all use checkAccess():
 *
 * - requireAdminPage(href) / requireOwnerPage(href) / requireRole(...roles) for pages: anonymous → /login, wrong role → 404 (the
 *   back-office isn't revealed to guests and owners), staff without double authentification → /admin/securite;
 * - requireAdminAction(href) / requireRoleAction(...roles) for server actions and requireAdminApi(request, href) /
 *   requireRoleApi(request, ...roles) for Route Handlers: AppError 401 UNAUTHENTICATED, 403 FORBIDDEN or
 *   403 TWO_FACTOR_REQUIRED.
 * The *Admin* variants take the roles of a back-office section from ADMIN_SECTIONS (lib/admin/sections.ts).
 *
 * The returned organizationId is the only one the caller may read or write: queries take it as their first
 * argument, as everywhere else in lib/server. Role, organization and 2FA status are read from the database on
 * every call (session cookie cache bypassed), so a role change or a revoked session takes effect at once.
 */

export interface Authorized {
  /**
   * locale: the member's back-office language (users.interfaceLocale), French when absent. partnerId: the partner a
   * PARTNER account works for (V2-2), always set for that role and only for it.
   */
  user: { id: string; name: string; email: string; role: Role; twoFactorEnabled: boolean; locale?: StaffLocale; partnerId?: string | null };
  organizationId: string;
}

export type AccessDenial = "UNAUTHENTICATED" | "FORBIDDEN" | "TWO_FACTOR_REQUIRED";
export type AccessResult = ({ ok: true } & Authorized) | { ok: false; reason: AccessDenial };

/** Roles that must have double authentification before any back-office access. */
export const TWO_FACTOR_ROLES: readonly Role[] = STAFF_ROLES;

export interface AccessOptions {
  /** Request headers (Route Handlers, tests); pages and actions default to next/headers. */
  headers?: Headers;
  /** Only for the enrollment page itself: let staff in before they turn on double authentification. */
  allowWithoutTwoFactor?: boolean;
}

/**
 * The access decision. Its one side effect, on success: the request is bound to the member's organization
 * (lib/server/db-scope.ts), so that every query the page, action or handler makes afterwards runs confined to it in
 * the database (row-level security, DATABASE_RLS=on).
 */
export async function checkAccess(roles: readonly Role[], opts: AccessOptions = {}): Promise<AccessResult> {
  const session = await auth.api.getSession({
    headers: opts.headers ?? (await requestHeaders()),
    query: { disableCookieCache: true },
  });
  // A deactivated account has no sessions left (lib/server/admin/users.ts revokes them); refuse it anyway.
  if (!session || session.user.deactivatedAt) return { ok: false, reason: "UNAUTHENTICATED" };
  const { id, name, email, organizationId, twoFactorEnabled } = session.user;
  const role = session.user.role as Role;
  if (!roles.includes(role) || !organizationId) return { ok: false, reason: "FORBIDDEN" };
  // V2-2: a partner's account without its partner (never, by users_partner_check) gets nothing.
  const partnerId = (session.user as { partnerId?: unknown }).partnerId;
  if (role === "PARTNER" && (typeof partnerId !== "string" || !partnerId)) return { ok: false, reason: "FORBIDDEN" };
  if (TWO_FACTOR_ROLES.includes(role) && !twoFactorEnabled && !opts.allowWithoutTwoFactor) {
    return { ok: false, reason: "TWO_FACTOR_REQUIRED" };
  }
  bindRequestToOrganization(organizationId);
  const locale = staffLocale((session.user as { interfaceLocale?: unknown }).interfaceLocale);
  // Business errors thrown later in this request (AppError) are written in the member's language.
  if ((STAFF_ROLES as readonly Role[]).includes(role)) bindRequestStaffLocale(locale);
  return {
    ok: true,
    user: { id, name, email, role, twoFactorEnabled: !!twoFactorEnabled, locale, ...(role === "PARTNER" && { partnerId: partnerId as string }) },
    organizationId,
  };
}

function enforceOnPage(result: AccessResult, next: string): Authorized {
  if (result.ok) return { user: result.user, organizationId: result.organizationId };
  if (result.reason === "UNAUTHENTICATED") redirect(`/login?next=${encodeURIComponent(next)}`);
  if (result.reason === "TWO_FACTOR_REQUIRED") redirect(TWO_FACTOR_SETUP_PATH);
  notFound();
}

/** A back-office page: the roles come from ADMIN_SECTIONS (lib/admin/sections.ts). */
export async function requireAdminPage(href: AdminPath, opts: Pick<AccessOptions, "headers"> = {}): Promise<Authorized> {
  const section = adminSection(href);
  const result = await checkAccess(section.roles, { ...opts, allowWithoutTwoFactor: href === TWO_FACTOR_SETUP_PATH });
  return enforceOnPage(result, href);
}

/** Any other page restricted to some roles. */
export async function requireRole(...roles: [Role, ...Role[]]): Promise<Authorized> {
  return enforceOnPage(await checkAccess(roles), "/admin");
}

/** The owner portal (/proprietaire, Lot 6b). */
export const OWNER_PORTAL_PATH = "/proprietaire";

/**
 * A page of the owner portal: OWNER of an organization only (anonymous → /login?next=<href>, any other role → 404).
 * Double authentification is optional for owners (offered on /proprietaire/securite, asked at sign-in once on).
 */
export async function requireOwnerPage(href: string = OWNER_PORTAL_PATH, opts: Pick<AccessOptions, "headers"> = {}): Promise<Authorized> {
  return enforceOnPage(await checkAccess(["OWNER"], opts), href.startsWith(OWNER_PORTAL_PATH) ? href : OWNER_PORTAL_PATH);
}

/** The partner portal (/partenaire, V2-2). */
export const PARTNER_PORTAL_PATH = "/partenaire";

/** What every partner-portal query is confined to: the organization (row-level security) and the partner. */
export interface PartnerViewer {
  userId: string;
  organizationId: string;
  partnerId: string;
}

export interface PartnerAuthorized extends Authorized {
  viewer: PartnerViewer;
}

function asPartner(a: Authorized): PartnerAuthorized {
  return { ...a, viewer: { userId: a.user.id, organizationId: a.organizationId, partnerId: a.user.partnerId! } };
}

/**
 * A page of the partner portal: PARTNER of an organization only, with its partner (anonymous → /login?next=<href>,
 * any other role → 404). Double authentification is optional for partners, as for owners (/partenaire/securite).
 */
export async function requirePartnerPage(href: string = PARTNER_PORTAL_PATH, opts: Pick<AccessOptions, "headers"> = {}): Promise<PartnerAuthorized> {
  return asPartner(enforceOnPage(await checkAccess(["PARTNER"], opts), href.startsWith(PARTNER_PORTAL_PATH) ? href : PARTNER_PORTAL_PATH));
}

/** A server action or Route Handler of the partner portal: AppError 401 / 403 otherwise. */
export async function requirePartnerAction(opts: Pick<AccessOptions, "headers"> = {}): Promise<PartnerAuthorized> {
  return asPartner(enforceAsError(await checkAccess(["PARTNER"], opts)));
}

/** The copropriétaires' portal (/copropriete, V2-5). */
export const COOWNER_PORTAL_PATH = "/copropriete";

/**
 * A page of the copropriétaires' portal: COOWNER of an organization only (anonymous → /login?next=<href>, any other
 * role → 404). Which copropriétés the account may see is decided by lib/server/syndic/coowner.ts (its copropriétaires'
 * rows), on every query. Double authentification is optional, as for owners (/copropriete/securite).
 */
export async function requireCoownerPage(href: string = COOWNER_PORTAL_PATH, opts: Pick<AccessOptions, "headers"> = {}): Promise<Authorized> {
  return enforceOnPage(await checkAccess(["COOWNER"], opts), href.startsWith(COOWNER_PORTAL_PATH) ? href : COOWNER_PORTAL_PATH);
}

/** A server action or Route Handler of the copropriétaires' portal: AppError 401 / 403 otherwise. */
export async function requireCoownerAction(opts: Pick<AccessOptions, "headers"> = {}): Promise<Authorized> {
  return enforceAsError(await checkAccess(["COOWNER"], opts));
}

function enforceAsError(result: AccessResult): Authorized {
  if (result.ok) return { user: result.user, organizationId: result.organizationId };
  if (result.reason === "UNAUTHENTICATED") throw new AppError(401, "UNAUTHENTICATED", "Connectez-vous pour continuer.");
  if (result.reason === "TWO_FACTOR_REQUIRED") {
    throw new AppError(403, "TWO_FACTOR_REQUIRED", "Activez la double authentification pour accéder à l'espace équipe.");
  }
  throw new AppError(403, "FORBIDDEN", "Accès refusé.");
}

/** Server actions: throws AppError (catch it to return { error }). */
export async function requireRoleAction(...roles: [Role, ...Role[]]): Promise<Authorized> {
  return enforceAsError(await checkAccess(roles));
}

/** Route Handlers, inside handle(): the AppError becomes a JSON 401/403. */
export async function requireRoleApi(request: Request, ...roles: [Role, ...Role[]]): Promise<Authorized> {
  return enforceAsError(await checkAccess(roles, { headers: request.headers }));
}

/** A back-office server action, with the roles of the section it belongs to. */
export async function requireAdminAction(href: AdminPath, opts: Pick<AccessOptions, "headers"> = {}): Promise<Authorized> {
  return enforceAsError(await checkAccess(adminSection(href).roles, opts));
}

/** A back-office Route Handler, with the roles of the section it serves. */
export async function requireAdminApi(request: Request, href: AdminPath): Promise<Authorized> {
  return enforceAsError(await checkAccess(adminSection(href).roles, { headers: request.headers }));
}
