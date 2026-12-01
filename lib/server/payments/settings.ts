import "server-only";
import { paymentsProvider, type PaymentProvider } from "@/lib/payments";
import type { PolicyKey } from "@/lib/payments/cancellation";
import { effectiveMode, effectivePolicy, settingsOf, type ModeKey, type PaymentSettingsValues } from "@/lib/payments/settings";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { Authorized } from "../authz";
import { recordAudit } from "../audit";
import { db } from "../db";
import { AppError } from "../errors";

/**
 * V2-1: an organization's online-payment parameters (Paiements → Paramètres, associés) and its homes' own rules (mode,
 * cancellation policy). Nothing here checks permissions: the callers did (requireAdminAction(PAYMENTS_PATH)).
 */

type Client = Prisma.TransactionClient | typeof db;

export async function paymentSettings(organizationId: string, client: Client = db): Promise<PaymentSettingsValues> {
  const row = await client.paymentSettings.findUnique({ where: { organizationId } });
  return settingsOf(row);
}

export interface PaymentsAvailability {
  provider: PaymentProvider;
  settings: PaymentSettingsValues;
  /** A provider is configured and the organization turned online payment on. */
  online: boolean;
}

export async function paymentsAvailability(organizationId: string, client: Client = db): Promise<PaymentsAvailability> {
  const provider = paymentsProvider();
  const settings = await paymentSettings(organizationId, client);
  return { provider, settings, online: provider.configured && settings.enabled };
}

/** What a home's direct booking asks online (NONE when online payment is off), and its policy. */
export async function listingPaymentRule(organizationId: string, listing: { paymentMode: ModeKey | null; cancellationPolicy: PolicyKey | null }, client: Client = db) {
  const av = await paymentsAvailability(organizationId, client);
  const mode = av.online ? effectiveMode(av.settings, listing.paymentMode) : "NONE";
  return { ...av, mode, policy: effectivePolicy(av.settings, listing.cancellationPolicy) };
}

export async function savePaymentSettings(actor: Authorized, v: PaymentSettingsValues): Promise<void> {
  const { organizationId } = actor;
  const data = {
    enabled: v.enabled,
    bookingMode: v.bookingMode,
    depositBps: v.depositBps,
    balanceDueDays: v.balanceDueDays,
    requireForConfirmation: v.requireForConfirmation,
    servicesEnabled: v.servicesEnabled,
    residentEnabled: v.residentEnabled,
    feeBps: v.feeBps,
    feeFixedCents: v.feeFixedCents,
    displayCurrencies: v.displayCurrencies,
    cancellationDefault: v.cancellationDefault,
    cancellationTiers: v.cancellationTiers as unknown as Prisma.InputJsonObject,
    checkoutMinutes: v.checkoutMinutes,
    balanceReminderDays: v.balanceReminderDays,
    receiptPrefix: v.receiptPrefix,
    updatedById: actor.user.id,
  };
  await db.$transaction(async (tx) => {
    await tx.paymentSettings.upsert({ where: { organizationId }, create: { organizationId, ...data }, update: data });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "payment.settings_updated", targetType: "organization", targetId: organizationId, details: { ...data, cancellationTiers: data.cancellationTiers } });
  });
}

export async function listingPaymentRules(organizationId: string) {
  return db.listing.findMany({ where: { organizationId, category: "HOME" }, select: { id: true, title: true, paymentMode: true, cancellationPolicy: true }, orderBy: [{ title: "asc" }, { id: "asc" }] });
}

export async function setListingPaymentRule(actor: Authorized, listingId: string, mode: ModeKey | null, policy: PolicyKey | null): Promise<void> {
  const { organizationId } = actor;
  await db.$transaction(async (tx) => {
    const l = await tx.listing.findFirst({ where: { id: listingId, organizationId }, select: { id: true, paymentMode: true, cancellationPolicy: true } });
    if (!l) throw new AppError(404, "NOT_FOUND", "Bien introuvable.");
    await tx.listing.update({ where: { id: l.id }, data: { paymentMode: mode, cancellationPolicy: policy } });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "payment.listing_rule_updated", targetType: "listing", targetId: l.id, details: { from: { mode: l.paymentMode, policy: l.cancellationPolicy }, to: { mode, policy } } });
  });
}
