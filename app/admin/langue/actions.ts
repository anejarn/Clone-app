"use server";

import { redirect } from "next/navigation";
import { isStaffLocale } from "@/lib/i18n/staff";
import { requireRoleAction } from "@/lib/server/authz";
import { setInterfaceLocale } from "@/lib/server/staff-locale";

/**
 * The language switch of the back-office's frame (AdminNav): a plain form (works without JavaScript) that stores the
 * member's language on their account, then goes back to the page (only a back-office path is accepted). Staff with
 * double authentification on, like every other back-office action (the switch is not shown before).
 */
export async function setInterfaceLocaleAction(form: FormData): Promise<void> {
  const access = await requireRoleAction("ADMIN", "AGENT");
  const locale = form.get("locale");
  const back = String(form.get("retour") ?? "/admin");
  const target = /^\/admin(\/[A-Za-z0-9/_-]*)?(\?[A-Za-z0-9=&_%.-]*)?$/.test(back) && !back.includes("//") ? back : "/admin";
  if (isStaffLocale(locale)) await setInterfaceLocale(access, locale);
  redirect(target);
}
