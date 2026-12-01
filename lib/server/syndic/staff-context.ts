import "server-only";
import { notFound } from "next/navigation";
import { staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "../authz";
import { db } from "../db";

/** A copropriété page of the Syndic section (V2-5): associés only; another organization's copropriété is a 404. */
export async function staffCopro(id: string) {
  const access = await requireAdminPage("/admin/syndic");
  const locale = access.user.locale ?? "fr";
  const copro = typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? await db.copropriete.findFirst({ where: { id, organizationId: access.organizationId } }) : null;
  if (!copro) notFound();
  return { access, locale, t: staffMessages(locale).syndic, all: staffMessages(locale), copro };
}
