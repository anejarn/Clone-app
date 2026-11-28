"use server";

import { refresh } from "next/cache";
import type { OwnerDocumentKind, OwnerResidency } from "@/lib/generated/prisma/enums";
import { dirhamsToCentimes } from "@/lib/money";
import { str, type FormState } from "@/lib/quality/form-state";
import { requireRoleAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { addOwnerDocument, MAX_OWNER_DOCUMENT_BYTES } from "@/lib/server/owner/documents";
import { decideExpenseApproval } from "@/lib/server/quality/approvals";
import { requestTermination } from "@/lib/server/quality/mandates";
import { saveOwnerSettings } from "@/lib/server/quality/owner-settings";
import { ID_RE } from "@/lib/server/schemas";

/**
 * The owner portal's actions (Lot 11): terminate a mandate (confirmation word, no fees), approve or refuse an expense
 * above their threshold, their settings (threshold, residency, bank account), a document added to their vault. Every
 * action checks again that the caller is an OWNER of an organization (requireRoleAction) and only touches their own
 * rows (lib/server/quality/, lib/server/owner/documents.ts: « introuvable » otherwise). Messages are French: the
 * pages show the owner's language for their own texts (t.mandate.*) when the action succeeds.
 */

const bad = (e: unknown): { error: string } => {
  if (e instanceof AppError) return { error: e.message };
  throw e;
};
const ok = (id: unknown): id is string => typeof id === "string" && ID_RE.test(id);

export async function terminateMandateAction(mandateId: string, prev: FormState, form: FormData): Promise<FormState> {
  const access = await requireRoleAction("OWNER").catch(bad);
  if ("error" in access) return access;
  if (!ok(mandateId)) return { error: "Mandat introuvable." };
  try {
    const r = await requestTermination(access, mandateId, { confirm: str(form.get("confirm")), reason: str(form.get("reason")) });
    refresh();
    return { message: `Résiliation enregistrée : fin du mandat le ${r.effectiveOn.split("-").reverse().join("/")}.`, saved: (prev.saved ?? 0) + 1 };
  } catch (e) {
    return bad(e);
  }
}

export async function decideExpenseAction(expenseId: string, approve: boolean, prev: FormState, form: FormData): Promise<FormState> {
  const access = await requireRoleAction("OWNER").catch(bad);
  if ("error" in access) return access;
  if (!ok(expenseId)) return { error: "Dépense introuvable." };
  try {
    await decideExpenseApproval(access, expenseId, approve, str(form.get("note")));
  } catch (e) {
    return bad(e);
  }
  refresh();
  return { message: approve ? "Dépense validée." : "Dépense refusée.", saved: (prev.saved ?? 0) + 1 };
}

export async function saveOwnerSettingsAction(prev: FormState, form: FormData): Promise<FormState> {
  const access = await requireRoleAction("OWNER").catch(bad);
  if ("error" in access) return access;
  const t = str(form.get("threshold")).trim();
  const threshold = t ? dirhamsToCentimes(t) : null;
  if (t && threshold === null) return { error: "Seuil invalide (montant en dirhams)." };
  const account = str(form.get("bankAccount"));
  try {
    await saveOwnerSettings(access, {
      expenseApprovalThresholdCents: threshold,
      residency: (str(form.get("residency")) || "RESIDENT") as OwnerResidency,
      residenceCountry: str(form.get("country")),
      accountHolder: str(form.get("holder")),
      bankName: str(form.get("bank")),
      ...(account.trim() && { bankAccount: account }),
      swiftBic: str(form.get("swift")),
    });
  } catch (e) {
    return bad(e);
  }
  refresh();
  return { message: "Réglages enregistrés.", saved: (prev.saved ?? 0) + 1 };
}

export async function addVaultDocumentAction(prev: FormState, form: FormData): Promise<FormState> {
  const access = await requireRoleAction("OWNER").catch(bad);
  if ("error" in access) return access;
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choisissez le fichier (PDF ou photo)." };
  if (file.size > MAX_OWNER_DOCUMENT_BYTES) return { error: `Fichier trop lourd : ${MAX_OWNER_DOCUMENT_BYTES / 1024 / 1024} Mo au maximum.` };
  const listingId = str(form.get("listingId"));
  try {
    await addOwnerDocument(
      access,
      { ownerId: access.user.id, listingId: ok(listingId) ? listingId : null, kind: str(form.get("kind")) as OwnerDocumentKind, title: str(form.get("title")), validUntil: str(form.get("validUntil")) || null },
      new Uint8Array(await file.arrayBuffer()),
    );
  } catch (e) {
    return bad(e);
  }
  refresh();
  return { message: "Document ajouté.", saved: (prev.saved ?? 0) + 1 };
}
