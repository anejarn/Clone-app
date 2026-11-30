import "server-only";
import type { OwnerResidency } from "@/lib/generated/prisma/enums";
import { encryptSecret } from "@/lib/secrets/access-codes";
import { recordAudit } from "../audit";
import type { Authorized } from "../authz";
import { db } from "../db";
import { AppError } from "../errors";

/**
 * An owner's own settings (Lot 11), written by the owner from the portal (/proprietaire/mandat): the approval
 * threshold of the expenses rebilled to them (empty = the organization's default, lib/quality/approval.ts), their residency and the bank account Sigma pays (statements of
 * non-residents: Office des changes, format to validate with the bank). The account number is encrypted (purpose
 * owner-bank-account, scope = the owner); only its last 4 characters are ever shown. Audited by field names only.
 */

export interface OwnerSettingsView {
  expenseApprovalThresholdCents: number | null;
  residency: OwnerResidency;
  residenceCountry: string;
  accountHolder: string;
  bankName: string;
  bankAccountLast4: string | null;
  swiftBic: string;
}

export const DEFAULT_OWNER_SETTINGS: OwnerSettingsView = { expenseApprovalThresholdCents: null, residency: "RESIDENT", residenceCountry: "", accountHolder: "", bankName: "", bankAccountLast4: null, swiftBic: "" };

export async function ownerSettings(organizationId: string, ownerId: string): Promise<OwnerSettingsView> {
  const s = await db.ownerSettings.findFirst({
    where: { organizationId, ownerId },
    select: { expenseApprovalThresholdCents: true, residency: true, residenceCountry: true, accountHolder: true, bankName: true, bankAccountLast4: true, swiftBic: true },
  });
  return s ?? DEFAULT_OWNER_SETTINGS;
}

/**
 * The organization's rules an owner is shown next to their own settings: the default approval threshold (used while
 * they set none of their own) and how a stay's revenue is attached to months (which decides how a mandate's
 * introductory commission is applied, lib/finance/split.ts).
 */
export async function organizationOwnerRules(organizationId: string): Promise<{ expenseApprovalDefaultCents: number | null; financeAllocation: "NIGHTS" | "CHECKOUT" }> {
  return db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { expenseApprovalDefaultCents: true, financeAllocation: true } });
}

export interface OwnerSettingsInput {
  expenseApprovalThresholdCents: number | null;
  residency: OwnerResidency;
  residenceCountry: string;
  accountHolder: string;
  bankName: string;
  /** undefined = unchanged, "" = removed, else the new IBAN / RIB. */
  bankAccount?: string;
  swiftBic: string;
}

export async function saveOwnerSettings(actor: Authorized, input: OwnerSettingsInput): Promise<void> {
  if (actor.user.role !== "OWNER") throw new AppError(403, "FORBIDDEN", "Accès refusé.");
  const { organizationId } = actor;
  const ownerId = actor.user.id;
  const t = input.expenseApprovalThresholdCents;
  if (t !== null && (!Number.isSafeInteger(t) || t < 0 || t > 100_000_000)) throw new AppError(422, "INVALID_THRESHOLD", "Seuil invalide.");
  if (input.residency !== "RESIDENT" && input.residency !== "NON_RESIDENT") throw new AppError(422, "INVALID_RESIDENCY", "Résidence invalide.");
  const country = input.residenceCountry.trim().toUpperCase();
  if (country && !/^[A-Z]{2}$/.test(country)) throw new AppError(422, "INVALID_COUNTRY", "Pays : code à deux lettres (FR, ES, BE…).");
  const swift = input.swiftBic.replace(/\s+/g, "").toUpperCase();
  if (swift && !/^([A-Z0-9]{8}|[A-Z0-9]{11})$/.test(swift)) throw new AppError(422, "INVALID_BIC", "BIC / SWIFT : 8 ou 11 caractères.");
  const holder = input.accountHolder.trim().slice(0, 160);
  const bank = input.bankName.trim().slice(0, 160);
  let account: { enc: string | null; last4: string | null } | undefined;
  if (input.bankAccount !== undefined) {
    const a = input.bankAccount.replace(/[\s-]+/g, "").toUpperCase();
    if (!a) account = { enc: null, last4: null };
    else if (!/^[A-Z0-9]{10,34}$/.test(a)) throw new AppError(422, "INVALID_ACCOUNT", "IBAN / RIB : 10 à 34 lettres et chiffres.");
    else account = { enc: encryptSecret(a, { organizationId, purpose: "owner-bank-account", scope: ownerId }), last4: a.slice(-4) };
  }
  await db.$transaction(async (tx) => {
    const before = await tx.ownerSettings.findFirst({ where: { organizationId, ownerId } });
    const data = {
      expenseApprovalThresholdCents: t,
      residency: input.residency,
      residenceCountry: country,
      accountHolder: holder,
      bankName: bank,
      swiftBic: swift,
      ...(account && { bankAccountEnc: account.enc, bankAccountLast4: account.last4 }),
    };
    const row = await tx.ownerSettings.upsert({ where: { ownerId }, create: { organizationId, ownerId, ...data }, update: data, select: { id: true } });
    const prev = (before ?? {}) as Record<string, unknown>;
    const changed = Object.keys(data).filter((k) => (k === "bankAccountEnc" ? !!account : prev[k] !== (data as Record<string, unknown>)[k]));
    await recordAudit(tx, { organizationId, actorId: ownerId, action: "owner_settings.updated", targetType: "owner_settings", targetId: row.id, details: { fields: changed.filter((k) => k !== "bankAccountLast4"), thresholdCents: t, residency: input.residency } });
  });
}
