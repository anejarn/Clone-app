import "server-only";
import { notFound } from "next/navigation";
import { staffMessages } from "@/lib/i18n/staff";
import type { Authorized } from "../authz";
import { db } from "../db";

/**
 * A copropriété page of the Syndic section (V2-5), once the page checked access (requireAdminPage("/admin/syndic"):
 * associés only); another organization's copropriété is a 404.
 */
export async function staffCopro(access: Authorized, id: string) {
  const locale = access.user.locale ?? "fr";
  const copro = typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? await db.copropriete.findFirst({ where: { id, organizationId: access.organizationId } }) : null;
  if (!copro) notFound();
  return { access, locale, t: staffMessages(locale).syndic, all: staffMessages(locale), copro };
}
