import { navFor, STAFF_ROLES } from "@/lib/admin/sections";
import { staffMessages } from "@/lib/i18n/staff";
import { checkAccess } from "@/lib/server/authz";
import { supervisedListingIds } from "@/lib/server/operations/supervision";
import { AdminNav } from "./AdminNav";

/**
 * The back-office frame around every /admin page. Reads the session, so it sits behind <Suspense> in the layout.
 * Draws nothing for visitors who aren't staff (the page itself answers 404 or redirects), and no sections for
 * staff who still have to turn on double authentification. In the member's language (lib/i18n/staff), with its direction.
 */
export async function AdminChrome() {
  const access = await checkAccess(STAFF_ROLES, { allowWithoutTwoFactor: true });
  if (!access.ok) return null;
  const role = access.user.role as "ADMIN" | "AGENT";
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale);
  // « Supervision » is shown to the agents who have a portfolio of homes only (cosmetic: the page checks again).
  const portfolio = access.user.twoFactorEnabled ? await supervisedListingIds(access) : [];
  const supervises = portfolio === null || portfolio.length > 0;
  const items = !access.user.twoFactorEnabled
    ? []
    : navFor(role)
        .filter((s) => supervises || s.href !== "/admin/supervision")
        .map(({ href, ready }) => ({ href, label: t.nav[href], ready }));
  return <AdminNav items={items} user={{ name: access.user.name, role }} locale={locale} t={{ ...t.chrome, role: t.roles[role], language: t.language.label }} canSwitchLanguage={access.user.twoFactorEnabled} />;
}
