"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { DIRECT_SITE_PATH } from "@/lib/admin/sections";
import { fill, staffMessages } from "@/lib/i18n/staff";
import { parsePromoForm } from "@/lib/promo";
import { str, type FormState } from "@/lib/quality/form-state";
import { textsFromForm } from "@/lib/site/neighbourhood";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { saveNeighbourhoodTexts } from "@/lib/server/neighbourhoods";
import { createPromoCode, deletePromoCode, updatePromoCode } from "@/lib/server/promo";
import { ID_RE } from "@/lib/server/schemas";

/**
 * Site de réservation directe (V2-3), associés only: promo codes and the neighbourhood pages' texts. Every action checks
 * the session, the role and double authentification again (requireAdminAction) and only touches the caller's
 * organization (« introuvable » otherwise); every write is audited (lib/server/promo.ts, neighbourhoods.ts).
 */

const texts = (a: { user: { locale?: Parameters<typeof staffMessages>[0] } }) => staffMessages(a.user.locale).direct.act;
const bad = (e: unknown, t?: ReturnType<typeof texts>): { error: string } => {
  if (e instanceof AppError) {
    if (t && e.code === "DUPLICATE") return { error: t.duplicate };
    if (t && e.code === "PROMO_USED") return { error: t.used };
    if (t && e.code === "NOT_FOUND") return { error: t.notFound };
    return { error: e.message };
  }
  throw e;
};

function parse(form: FormData, t: ReturnType<typeof texts>) {
  const parsed = parsePromoForm(
    (k) => str(form.get(k)),
    (k) => form.getAll(k).map((v) => str(v)),
  );
  if (!parsed.ok) return { error: fill(t.fix, { fields: parsed.fields.map((f) => t.fields[f]).join(", ") }) };
  return parsed;
}

export async function createPromoAction(prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(DIRECT_SITE_PATH).catch((e) => bad(e));
  if ("error" in a) return a;
  const t = texts(a);
  const p = parse(form, t);
  if ("error" in p) return p;
  try {
    await createPromoCode(a, p.input);
  } catch (e) {
    return bad(e, t);
  }
  refresh();
  return { message: t.created, saved: (prev.saved ?? 0) + 1 };
}

export async function updatePromoAction(id: string, prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(DIRECT_SITE_PATH).catch((e) => bad(e));
  if ("error" in a) return a;
  const t = texts(a);
  if (typeof id !== "string" || !ID_RE.test(id)) return { error: t.notFound };
  const p = parse(form, t);
  if ("error" in p) return p;
  try {
    await updatePromoCode(a, id, p.input);
  } catch (e) {
    return bad(e, t);
  }
  refresh();
  return { message: t.saved, saved: (prev.saved ?? 0) + 1 };
}

export async function deletePromoAction(id: string): Promise<FormState> {
  const a = await requireAdminAction(DIRECT_SITE_PATH).catch((e) => bad(e));
  if ("error" in a) return a;
  const t = texts(a);
  if (typeof id !== "string" || !ID_RE.test(id)) return { error: t.notFound };
  try {
    await deletePromoCode(a, id);
  } catch (e) {
    return bad(e, t);
  }
  redirect("/admin/site/codes-promo");
}

export async function saveNeighbourhoodAction(slug: string, prev: FormState, form: FormData): Promise<FormState> {
  const a = await requireAdminAction(DIRECT_SITE_PATH).catch((e) => bad(e));
  if ("error" in a) return a;
  const t = texts(a);
  if (typeof slug !== "string" || !/^[a-z0-9-]{1,80}$/.test(slug)) return { error: t.placeNotFound };
  try {
    await saveNeighbourhoodTexts(a, slug, textsFromForm((k) => str(form.get(k))));
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") return { error: t.placeNotFound };
    return bad(e);
  }
  refresh();
  return { message: t.textsSaved, saved: (prev.saved ?? 0) + 1 };
}
